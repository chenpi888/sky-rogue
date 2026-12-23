# Sky Rogue — Everything Fuses

A 3–5 minute arena-survival roguelite for the browser, built for the
Cloud9 x JetBrains "Sky's The Limit" Hackathon 2026 (Category 3: Event Mini Game).

**Play it:** https://sky-draft-60.pages.dev/

## The hook: everything fuses

Three fusion systems drive every run:

1. **Monsters fuse** — enemies left alive too long merge into stronger named
   forms (Aegis Turret, Deadeye Artillery, Comet Bomb, Bastion Fortress,
   Hive Mother, Phantom Reaper). Kill either half to interrupt the fusion.
2. **Cards fuse** — 32 upgrade cards in 4 families combine into 8 fighter
   fusion recipes (including a three-card recipe). Your ship visibly grows
   each fusion module.
3. **Fusion cores** — dropped cores force a choice: absorb for power,
   inherit a trait, or detonate for a screen-clearing blast.

Bosses also absorb their own minions to fuse — interrupt them by killing
the food.

## Features

- 12 enemy types, elites, bosses, monster tides, objective zones, risk events
- HYPE meter and Crowd Surge, graze/dash chain detonations, ENCORE revive
- 7 pickup items (magnet, double score, shield, rapid fire, bomb, heal, slow)
- Adaptive synthesized music: four phase themes, intensity ramps with survival
  time, build-ups before tides/bosses, drops on fusion — all WebAudio, no audio files
- Four arena phases with distinct ground structure and landmarks
- **8 languages**: 中文 / English / 日本語 / 한국어 / Español / Français / Deutsch / Português
- **Global leaderboard** (Cloudflare Pages + KV) with anti-cheat plausibility checks
- Crash-resume: an interrupted run can be continued from the menu
- Mobile-first: virtual joystick, dash button, portrait & landscape, compact HUD

## Controls

- Move: WASD / arrow keys, or touch joystick
- Dash: Space / Shift, or the on-screen button (2 charges)
- Weapons fire automatically — focus on positioning and build choices

## Tech stack

- Single-file HTML5 Canvas game (`index.html`), vanilla JavaScript, no build step
- WebAudio synthesized music & SFX (lookahead scheduler, layered intensity)
- Cloudflare Pages for hosting; `_worker.js` serves static files and the
  `/api/scores` leaderboard API backed by a KV namespace (`LB` binding)

## Run locally

Open `index.html` in any modern browser. The leaderboard needs the worker:
deploy the folder to Cloudflare Pages (Direct Upload) and bind a KV
namespace as `LB`; without it the game still runs and shows the board as
unavailable.

## License

MIT — see [LICENSE](LICENSE). All artwork, names, and music are original.
