# EMBERCLOCK: Chronicles of the Sundering

> *When the Great Sundial fractured at 11:59:59, five Resonant Gears scattered across Aethel-Vane. Wield the Chrono-Astrolabe, bend time to your blade, and decide what follows Zero Hour.*

- **Play Live on Cloudflare Workers**: [https://emberclock.danielgriva.workers.dev](https://emberclock.danielgriva.workers.dev)
- **Source Repository**: [https://github.com/Danielgriva/emberclock](https://github.com/Danielgriva/emberclock)

A 60fps 2D Chrono-Action RPG built with **Vite 6**, **TypeScript 5 (strict)**, **Canvas 2D**, **Procedural Web Audio**, and **Vanilla CSS**, deployed on **Cloudflare Workers** with **Workers Static Assets** and a **SQLite-backed Durable Object** API.

---

## Key Features

### Five-Chapter Campaign & Five Multi-Phase Bosses
1. **Chapter I — The Sunless Foundry**: Pressure-plate foundry gates and **Vulkan-09, The Kiln Warden**.
2. **Chapter II — The Verdigris Aqueducts**: Chrono-Stasis gear locks and **Sister Maren, Tide-Clock Oracle**.
3. **Chapter III — The Obsidian Spire**: Dual-plate Echo Rewind puzzles, swinging pendulums, and **Archon Vex, The Pendulum Knight**.
4. **Chapter IV — The Shattered Observatory**: Combined Stasis + Rewind gauntlet and **The Eclipse Engine**.
5. **Chapter V — The Zero Hour Sanctum**: Final ascent against **Chronarch Solis, The Unwound God** (3-phase climactic encounter).

### Chrono-Action Combat & Time Mechanics
- **3-Hit Combo & Dash-Cancel**: Crisp escalating 3-hit melee combo (`1.0×` → `1.15×` → `1.65×`) with immediate dash-cancel and i-frames.
- **Timed Parry & Projectile Reflection**: Stagger melee attackers or deflect incoming projectiles back at `2.5×` damage and `1.6×` velocity.
- **Chrono Stasis (`Q`)**: Freeze enemies, projectiles, rotating chrono-gears, and pendulum hazards in an amber stasis bubble — then detonate stored kinetic damage at `1.35×` AoE shatter.
- **Echo Rewind (`E`)**: Rewind along a 3.0-second 30Hz temporal ring buffer while spawning an **Echo Clone** that replays your attacks and holds down dual pressure plates.
- **Overdrive (`R`)** & **Boss Rush Arena**: Fight all 5 bosses back-to-back in a timed gauntlet or practice individual duels.

### Narrative, Progression & Visual Craft
- **Branching Chrono Paths & 3 Endings**: Five major temporal choices across **Preserver**, **Breaker**, and **Weaver** paths shape dialogue, boons, and unlock three distinct epilogue endings.
- **7-Era Interactive Visual Timeline & Time-Jump**: Explore 20 historical nodes across 7 eras (`-1200 CY` to `0 CY+`) and **Time-Jump** directly back into unlocked chapters while keeping all upgrades and relics.
- **Forge & Buildcraft**: 5 Forge upgrade tracks (`Blade`, `Astrolabe`, `Plating`, `Echo Core`, `Stasis Lens`), **14 Chrono Relics** with active combat hooks, **10 Enemy Archetypes** + 5 Boss Bestiary entries, and **16 Achievements**.
- **Studio-Grade Procedural Web Audio**: Zero external audio files — 6-mood lookahead step-sequencer (`title`, `explore`, `combat`, `boss`, `victory`, `silent`), 55 synthesized SFX, algorithmic stereo reverb, character voice blips, and real-time Stasis low-pass / Rewind pitch warps.
- **Pooled 60fps 2D VFX Engine**: 1,200-particle pre-allocated pool, tapered crescent slash trails, hitstop & slow-mo camera rig, dynamic warm light pools, and atmospheric post-FX vignettes.
- **14 Bespoke Painterly Art Assets**: Custom WebP title key art, 6 character/boss portraits, 5 chapter biome banners, and heraldic crest emblem.

### Cloudflare Workers Backend (`worker/index.ts`)
- Powered by **Workers Static Assets** (`run_worker_first: ["/api/*"]`, SPA fallback, immutable asset caching & security headers in `public/_headers`), **Workers Logs & Traces** observability, and the **`EmberclockStore`** SQLite-backed Durable Object (`new_sqlite_classes`):
  - `GET /api/health` — Service health & version telemetry
  - `GET /api/leaderboard?mode=campaign|boss_rush|speedrun&limit=25` — Ranked runs per mode
  - `POST /api/leaderboard` — Validated run submission
  - `GET /api/stats` — Global run count, average clear time, ending & Chrono Path distributions
  - `POST /api/save` & `GET /api/save/:code` — 8-character cross-browser Cloud Save Sync

---

## Controls

| Action | Keyboard / Mouse | Gamepad |
| --- | --- | --- |
| Move | `W` `A` `S` `D` or Arrow Keys | Left Stick |
| Aim | Mouse Cursor | Right Stick / Move Dir |
| Blade Combo (3-Hit) | `Left Click` or `J` | `X` / `RB` |
| Timed Parry / Reflect | `Right Click` or `K` | `LB` / `B` |
| Chrono Dash | `Space` or `Shift` | `A` |
| Chrono Stasis | `Q` | `Y` |
| Echo Rewind | `E` | `LT` |
| Overdrive | `R` | `RT` |
| Interact (Shrine / Anvil) | `F` | `A` (near prop) |
| Visual Timeline | `T` | `View` / `Select` |
| Forge / Codex | `Tab` / `C` | — |
| Mute Audio / Pause | `M` / `Esc` | `Start` |

---

## Local Development, Testing & Deployment

```bash
# Install dependencies
npm install

# Run local Vite dev server (proxies /api to 127.0.0.1:8787)
npm run dev

# Run local Cloudflare Worker + SQLite Durable Objects
npx wrangler dev

# Strict TypeScript typecheck
npm run typecheck

# Run full Vitest suite (6 suites, 49 tests)
npm test

# Production build (outputs optimized chunks to ./dist)
npm run build

# Regenerate Cloudflare Worker binding types
npm run cf:types

# Deploy live to Cloudflare Workers
npm run deploy
```

## Project Structure

```text
emberclock/
├── index.html               # Entry shell, SEO metadata, Google Fonts, LCP preloads
├── wrangler.jsonc           # Cloudflare Workers config (Static Assets, SQLite DO, Observability)
├── vite.config.ts           # Vite 6 production build & chunk splitting
├── public/
│   ├── _headers             # Immutable cache & security headers for Workers Static Assets
│   └── assets/              # 14 web-optimized painterly WebP/PNG game assets
├── worker/
│   └── index.ts             # Cloudflare Worker API & EmberclockStore SQLite Durable Object
├── src/
│   ├── types/               # Shared strict TypeScript contracts (game, story, audio, vfx, api)
│   ├── assets/              # Asset URL manifest & non-blocking preloader
│   ├── data/                # 5 chapters, branching dialogue, 7-era timeline, relics, bestiary, upgrades, achievements
│   ├── services/            # Offline-safe API client & 3-slot + autosave + cloud sync SaveManager
│   ├── audio/               # Procedural Web Audio engine, 55 SFX SoundBank, 6-mood MusicSequencer
│   ├── vfx/                 # Pooled particles, slash trails, camera rig, floating text, lighting overlay
│   ├── engine/              # Fixed-step input, collisions, ChronoSystem, PuzzleSystem, ProgressionSystem
│   ├── combat/              # Player combat, 10 enemy archetypes, 5 multi-phase bosses, projectiles, 14 relic hooks
│   ├── render/              # Procedural biome tile cache, WorldRenderer, EntityRenderer, MinimapRenderer
│   ├── ui/                  # Title screen, HUD, Dialogue, Timeline, Forge, Codex, Leaderboard, Boss Rush, Victory/GameOver
│   ├── game/                # GameController integrating all subsystems into a 60fps loop
│   ├── styles/              # Design tokens & handcrafted parchment/brass/obsidian UI CSS
│   └── main.ts              # Bootstrap entry point
└── tests/                   # 6 Vitest suites covering data, audio/vfx, engine, combat, worker/services, integration
```
