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
    headers: { "content-type": "application/json; charset=utf-8",
               "cache-control": "no-store" },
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
  } catch (e) { return []; }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }
    if (url.pathname !== "/api/scores" && url.pathname !== "/api/ghost")
      return json({ error: "not found" }, 404);
    if (!env.LB) return json({ error: "leaderboard not configured" }, 503);

    /* v33 ghost rival: best trajectory per board, stored apart from
       the score board so GET /api/scores stays small. */
    if (url.pathname === "/api/ghost") {
      if (request.method !== "GET") return json({ error: "method not allowed" }, 405);
      const gmode = url.searchParams.get("mode") === "daily" ? "daily" : "normal";
      const gday = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("day") || "")
        ? url.searchParams.get("day") : null;
      const key = "ghost:" + gmode + "|" + (gday || "");
      try {
        const raw = await env.LB.get(key);
        if (!raw) return json({ error: "no ghost yet" }, 404);
        return json(JSON.parse(raw));
      } catch (e) { return json({ error: "no ghost yet" }, 404); }
    }

    if (request.method === "GET") {
      const limit = Math.min(100, Math.max(1,
        parseInt(url.searchParams.get("limit") || "50", 10) || 50));
      const board = await readBoard(env);
      /* v32: ?mode=daily&day=YYYY-MM-DD filters the daily board;
         no mode = whole board (old clients unchanged). Entries
         written before v32 have no mode and count as normal. */
      const mode = url.searchParams.get("mode");
      const day = url.searchParams.get("day");
      const view = mode
        ? board.filter(e => (e.mode || "normal") === mode &&
                            (!day || e.day === day))
        : board;
      return json({ scores: view.slice(0, limit), total: view.length });
    }

    if (request.method === "POST") {
      let body;
      try { body = await request.json(); }
      catch (e) { return json({ error: "bad json" }, 400); }
      const entry = {
        name: cleanName(body.name),
        score: Math.floor(+body.score || 0),
        kills: Math.floor(+body.kills || 0),
        time: Math.floor(+body.time || 0),
        level: Math.floor(+body.level || 1),
        fusions: Math.floor(+body.fusions || 0),
        mode: body.mode === "daily" ? "daily" : "normal",
        day: /^\d{4}-\d{2}-\d{2}$/.test(body.day || "") ? body.day : null,
        at: Date.now(),
      };
      if (!validScore(entry)) return json({ error: "implausible score" }, 422);

      /* per-IP rate limit: one submission per 20s (KV TTL) */
      const ip = request.headers.get("cf-connecting-ip") || "unknown";
      const rlKey = "rl:" + ip;
      if (await env.LB.get(rlKey)) {
        return json({ error: "too fast, wait a few seconds" }, 429);
      }
      await env.LB.put(rlKey, "1", { expirationTtl: 20 });

      const board = await readBoard(env);
      board.push(entry);
      board.sort((a, b) => b.score - a.score || b.kills - a.kills);
      /* keep top-100 per board (normal + each daily date) so daily
         scores are never crowded out by the all-time board */
      const groups = {};
      for (const e of board) {
        const k = (e.mode || "normal") + "|" + (e.day || "");
        (groups[k] = groups[k] || []).push(e);
      }
      const trimmed = Object.values(groups)
        .flatMap(g => g.slice(0, MAX_ENTRIES))
        .sort((a, b) => b.score - a.score || b.kills - a.kills)
        .slice(0, 600);
      await env.LB.put("top", JSON.stringify(trimmed));
      /* v33: keep the best ghost per board. Trajectory is delta-encoded
         base36 (client), hard-capped and charset/point validated here;
         only a board-topping score replaces the stored ghost, and the
         existing per-IP rate limit + score plausibility already ran. */
      const ghost = typeof body.ghost === "string" ? body.ghost : null;
      if (ghost && ghost.length <= 24000 && /^[0-9a-z,;-]+$/.test(ghost)) {
        const segs = ghost.split(";");
        let gx = 0, gy = 0, okGhost = segs.length >= 8 && segs.length <= 1600;
        if (okGhost) for (const seg of segs) {
          const parts = seg.split(",");
          if (parts.length !== 3) { okGhost = false; break; }
          const dx = parseInt(parts[0], 36), dy = parseInt(parts[1], 36);
          if (!Number.isFinite(dx) || !Number.isFinite(dy) ||
              Math.abs(dx) > 400 || Math.abs(dy) > 400) { okGhost = false; break; }
          gx += dx; gy += dy;
          if (Math.abs(gx) > 900 || Math.abs(gy) > 900) { okGhost = false; break; }
        }
        if (okGhost) {
          const gkey = "ghost:" + entry.mode + "|" + (entry.day || "");
          let prev = null;
          try { const raw = await env.LB.get(gkey); prev = raw ? JSON.parse(raw) : null; }
          catch (e) { prev = null; }
          if (!prev || entry.score > (prev.score || 0)) {
            await env.LB.put(gkey, JSON.stringify({
              name: entry.name, score: entry.score, time: entry.time,
              seed: typeof body.seed === "string" ? body.seed.slice(0, 16) : null,
              track: ghost, at: entry.at,
            }));
          }
        }
      }
      /* rank within the board the entry belongs to */
      const sameBoard = trimmed.filter(e =>
        (e.mode || "normal") === entry.mode &&
        (entry.mode !== "daily" || e.day === entry.day));
      const rank = sameBoard.indexOf(entry) + 1; /* 0 if cut */
      return json({ ok: true, rank: rank || null,
                    scores: sameBoard.slice(0, 50),
                    total: sameBoard.length });
    }

    return json({ error: "method not allowed" }, 405);
  },
};
