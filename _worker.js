/* Sky Rogue global leaderboard — Cloudflare Pages advanced-mode worker.
   Static assets are served via env.ASSETS; /api/scores is the shared
   global board backed by a KV namespace bound as `LB`.
   Setup (one time, dashboard): Workers & Pages > KV > Create namespace
   "sky-rogue-lb"; then Pages project sky-draft-60 > Settings >
   Functions > KV namespace bindings > add variable name LB.
   Without the binding the API returns 503 and the game degrades to
   "leaderboard offline" — the game itself never breaks. */

const MAX_ENTRIES = 100;
const BLOCKED = ["fuck", "shit", "bitch", "nigger", "faggot", "admin",
    "傻逼", "操你", "去死", "习近平", "共产党"];

function json(obj, status = 200) {
    return new Response(JSON.stringify(obj), {
        status,
        headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store"
        },
    });
}

function cleanName(raw) {
    let name = String(raw || "").replace(/[<>&"'`\\]/g, "")
        .replace(/\s+/g, " ").trim().slice(0, 16);
    if (!name) name = "PILOT";
    const low = name.toLowerCase();
    if (BLOCKED.some(w => low.includes(w))) name = "PILOT";
    return name;
}

function validScore(b) {
    const num = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
    if (!num(b.score, 0, 3000000)) return false;
    if (!num(b.kills, 0, 6000)) return false;
    if (!num(b.time, 0, 3600)) return false;
    if (!num(b.level, 1, 80)) return false;
    if (!num(b.fusions, 0, 16)) return false;
    /* plausibility: score must be reachable from kills + survival time.
       Generous ceiling (surge 2x, bosses, chests) but kills instant
       999999-style forgeries with no run behind them. */
    const ceiling = b.kills * 600 + b.time * 400 + 80000;
    if (b.score > ceiling) return false;
    if (b.kills > b.time * 14 + 60) return false; /* kill rate cap */
    return true;
}

async function readBoard(env) {
    try {
        const raw = await env.LB.get("top");
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
    } catch (e) {
        return [];
    }
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (!url.pathname.startsWith("/api/")) {
            return env.ASSETS.fetch(request);
        }
        if (url.pathname !== "/api/scores") return json({error: "not found"}, 404);
        if (!env.LB) return json({error: "leaderboard not configured"}, 503);

        if (request.method === "GET") {
            const limit = Math.min(100, Math.max(1,
                parseInt(url.searchParams.get("limit") || "50", 10) || 50));
            const board = await readBoard(env);
            return json({scores: board.slice(0, limit), total: board.length});
        }

        if (request.method === "POST") {
            let body;
            try {
                body = await request.json();
            } catch (e) {
                return json({error: "bad json"}, 400);
            }
            const entry = {
                name: cleanName(body.name),
                score: Math.floor(+body.score || 0),
                kills: Math.floor(+body.kills || 0),
                time: Math.floor(+body.time || 0),
                level: Math.floor(+body.level || 1),
                fusions: Math.floor(+body.fusions || 0),
                at: Date.now(),
            };
            if (!validScore(entry)) return json({error: "implausible score"}, 422);

            /* per-IP rate limit: one submission per 20s (KV TTL) */
            const ip = request.headers.get("cf-connecting-ip") || "unknown";
            const rlKey = "rl:" + ip;
            if (await env.LB.get(rlKey)) {
                return json({error: "too fast, wait a few seconds"}, 429);
            }
            await env.LB.put(rlKey, "1", {expirationTtl: 20});

            const board = await readBoard(env);
            board.push(entry);
            board.sort((a, b) => b.score - a.score || b.kills - a.kills);
            const trimmed = board.slice(0, MAX_ENTRIES);
            await env.LB.put("top", JSON.stringify(trimmed));
            const rank = trimmed.indexOf(entry) + 1; /* 0 if cut from top 100 */
            return json({
                ok: true, rank: rank || null,
                scores: trimmed.slice(0, 50), total: trimmed.length
            });
        }

        return json({error: "method not allowed"}, 405);
    },
};
