# EMBERCLOCK: Chronicles of the Sundering (v2.0.0)

> *When the Great Sundial fractured at 11:59:59, five Resonant Gears scattered across Aethel-Vane. Wield the Chrono-Astrolabe, bend time to your blade, and decide what follows Zero Hour.*

- **Play Live on Cloudflare Workers**: [https://emberclock.danielgriva.workers.dev](https://emberclock.danielgriva.workers.dev)
- **Source Repository**: [https://github.com/Danielgriva/emberclock](https://github.com/Danielgriva/emberclock)

A 60fps 2D Chrono-Action RPG built with **Vite 6**, **TypeScript 5 (strict)**, **Canvas 2D**, **Procedural Web Audio**, and **Vanilla CSS**, powered by **Cloudflare Workers**, **Workers Static Assets**, **SQLite Durable Objects**, and the **Cloudflare Agents SDK**.

---

## Key Features

### Cloudflare Agents SDK v2.0 — Living World & Cross-Device Chronicle
- **`ChronoNexusAgent` (`/agents/chrono-nexus-agent/aethel-vane`)**: Server-authoritative SQLite Agent with hibernating WebSocket sync:
  - **Live Online Presence**: Real-time count and active Chrono-Smith roster across Aethel-Vane.
  - **Chrono-Rift World Events**: 15-minute scheduled rotation (`scheduleEvery`) of 6 global world mutators (*Ember Surge*, *Harmonic Stasis*, *Pendulum Haste*, *Eclipse Bounty*, *Verdigris Ward*, *Zero Hour Frenzy*).
  - **Daily Sundering Challenge**: Cron-scheduled (`0 0 * * *`) deterministic daily seed challenge with live Daily Leaderboard and shard bounties.
  - **Streaming Chrono-Oracle**: Real-time streaming tactical & build advisor (`@callable({ streaming: true })`) covering all 5 bosses, 14 relics, puzzles, and Chrono Paths.
  - **Community Chrono-Echoes**: Asynchronous multiplayer cairns left in-world across Chapters 1–5.
- **`PlayerChronicleAgent` (`/agents/player-chronicle-agent/:code`)**: Per-sync-code SQLite Agent enabling cross-device desktop ↔ mobile play:
  - **Save Revision History & 1-Click Rollback**: Stores up to 20 timestamped cloud save revisions with instant restore and automatic mirroring to `EmberclockStore`.
  - **Relic Build Presets & Personal Run Journal**: Save/equip/delete up to 8 custom relic loadouts and track personal run history across devices.
- **Backward-Compatible REST API (`/api/*`)**: `GET /api/health` (`v2.0.0`, `agentsEnabled: true`), `GET/POST /api/leaderboard` (atomic SQL `rank` + live Nexus ingestion), `GET /api/stats`, and `GET/POST /api/save` (8-char sync code preserving mobile preferences).

### Five-Chapter Campaign & Five Multi-Phase Bosses
1. **Chapter I — The Sunless Foundry**: Pressure-plate foundry gates and **Vulkan-09, The Kiln Warden** (Core-Interrupt Stasis window).
2. **Chapter II — The Verdigris Aqueducts**: Chrono-Stasis gear locks and **Sister Maren, Tide-Clock Oracle** (Undertow Time-Freeze pools escapable via Echo Rewind).
3. **Chapter III — The Obsidian Spire**: Dual-plate Echo Rewind puzzles, swinging pendulums, and **Archon Vex, The Pendulum Knight** (Crimson Counter-Stance & crescent dashes).
4. **Chapter IV — The Shattered Observatory**: Combined Stasis + Rewind gauntlet and **The Eclipse Engine** (Phase 2 Overclock Tether & astrolabe crossfire).
5. **Chapter V — The Zero Hour Sanctum**: Final ascent against **Chronarch Solis, The Unwound God** (3-phase encounter with Mirror Clones, Clockhand Lasers, and Zero Hour Time-Stop Shockwave).

### Go-Wild Chrono-Action Combat Overhaul
- **3-Hit Combo, Dash-Cancel & Heavy Charge Cleave**: Escalating combo (`1.0×` → `1.15×` → `1.65×`), 2 base Chrono Dash charges, and `0.45s` Hold-Attack **Crucible Cleave** (`2.2×` wide arc that shatters Sentinel shields and detonates frozen Stasis targets early).
- **Perfect Chrono Dodge & Parry Riposte**: Dodging through danger in the first `0.14s` triggers **Perfect Chrono Dodge** (micro slow-mo, `+15` Chrono, `50%` dash cooldown refund); Timed Parry reflects projectiles at `2.5×` damage and unlocks a `1.1s` guaranteed `2.0×` crit **Parry Riposte** window.
- **Combo Rank Meter (`D → C → B → A → S → SSS ZERO HOUR`)**: Scales slash intensity, Chrono regen, and shard yield with live HUD rank dial.
- **Chrono Stasis (`Q`) & Echo Rewind / Anchor (`E`)**: Freeze enemies, projectiles, Chrono-Gears, and Pendulums for `1.35×` AoE kinetic shatter; tap `[E]` to rewind 3.0s leaving an attacking Echo Clone or hold `[E]` to plant an explicit Echo Anchor.
- **Overdrive (`R`) & Boss Rush Arena**: Fight all 5 bosses back-to-back or duel any boss individually.

### Narrative, Audio, VFX & Mobile/PWA Polish
- **Branching Chrono Paths & 3 Endings**: Five major temporal choices across **Preserver**, **Breaker**, and **Weaver** unlock three distinct epilogue endings and live world alignment shifts.
- **7-Era Interactive Visual Timeline & Time-Jump**: Explore 20 historical nodes (`-1200 CY` to `0 CY+`), replay unlocked scenes, and Time-Jump between chapters with all upgrades and relics intact.
- **Forge & Buildcraft**: 5 Forge upgrade tracks, **14 Chrono Relics** with active combat hooks, **10 Enemy Archetypes** + 5 Boss Bestiary entries, and **16 Achievements** with live progress tracking.
- **Dynamic Procedural Web Audio**: Zero external audio files — 6-mood lookahead step-sequencer with per-biome instrumentation (`setBiome`) and boss phase escalation (`setBossPhase`), 55+ synthesized SFX (including `chrono_dodge`), algorithmic reverb, and real-time Stasis/Rewind filter warps.
- **HiDPI 60fps 2D VFX & Mobile Ergonomics**: 1,200-particle pool, DPR-accurate post-FX & Astrolabe minimap, floating dual-thumb virtual joystick, ergonomic radial action cluster with cooldown rings, smart mobile auto-aim & Stasis puzzle targeting, `>= 44×44px` touch hit targets across `390×844` Portrait & `844×390` Landscape, tactile haptics, and installable **PWA** (`manifest.webmanifest`).

---

## Controls

| Action | Keyboard / Mouse | Touch (Mobile) | Gamepad |
| --- | --- | --- | --- |
| Move | `W` `A` `S` `D` or Arrow Keys | Left-Half Floating Virtual Joystick | Left Stick |
| Aim | Mouse Cursor | Smart Auto-Aim / Move Facing | Right Stick / Move Dir |
| Blade Combo / Charge Cleave | `Left Click` / `J` (Hold `0.45s` Cleave) | Right Thumb `Slash` (Hold Cleave) | `X` / `RB` |
| Timed Parry / Reflect | `Right Click` or `K` | Right Radial `Parry` | `LB` / `B` |
| Chrono Dash (2 Charges) | `Space` or `Shift` | Right Radial `Dash` | `A` |
| Chrono Stasis | `Q` | Right Radial `Stasis` | `Y` |
| Echo Rewind / Hold Anchor | `E` (Hold `0.42s` Anchor) | Right Radial `Rewind` | `LT` |
| Overdrive | `R` | Right Radial `Overdrive` | `RT` |
| Interact (Shrine / Anvil) | `F` | Contextual `Interact` Tap Pill | `A` (near prop) |
| Visual Timeline / Chrono Nexus | `T` / `N` | Top HUD `⏳` / Pause `Chrono Nexus` | `Back` / `Select` |
| Forge / Codex | `Tab` / `C` | Top HUD `⚒` / `📖` Buttons | — |
| Mute / Fullscreen / Pause | `M` / — / `Esc` or `P` | Top HUD `🔊` / `⛶` / `⏸` Buttons | `Start` |

---

## Local Development, Testing & Deployment

```bash
# Install dependencies
npm install

# Run local Vite dev server (proxies /api and /agents WebSockets to 127.0.0.1:8787)
npm run dev

# Run local Cloudflare Worker + SQLite Durable Objects + Agents SDK
npx wrangler dev

# Strict TypeScript typecheck
npm run typecheck

# Run full Vitest suite (7 suites, 65 tests)
npm test

# Production build (outputs split chunks to ./dist with 0 warnings)
npm run build

# Regenerate Cloudflare Worker binding types
npm run cf:types

# Deploy live to Cloudflare Workers
npm run deploy
```

## Project Structure

```text
emberclock/
├── index.html                   # Entry shell, SEO/PWA metadata, Google Fonts, LCP preloads
├── wrangler.jsonc               # Cloudflare Workers config (Static Assets, v1 DO + v2 Agents, Observability)
├── vite.config.ts               # Vite 6 production build, chunk splitting & /api + /agents WS proxy
├── public/
│   ├── _headers                 # Immutable cache & security headers for Workers Static Assets
│   ├── manifest.webmanifest     # PWA web app manifest for Add-to-Home-Screen
│   └── assets/                  # 14 web-optimized painterly WebP/PNG game assets
├── worker/
│   ├── index.ts                 # Cloudflare Worker HTTP API, EmberclockStore DO & /agents/* router
│   ├── shared/validation.ts     # Strict shared input & save validation
│   └── agents/
│       ├── ChronoNexusAgent.ts      # Live world state, presence, Rift/Daily schedules, Echoes, streaming Oracle
│       └── PlayerChronicleAgent.ts  # Cross-device save sync, 20-rev rollback, build presets, run journal
├── src/
│   ├── types/                   # Shared strict TypeScript contracts (game, story, audio, vfx, api/agents)
│   ├── assets/                  # Asset URL manifest & non-blocking preloader
│   ├── data/                    # 5 chapters, branching dialogue, 7-era timeline, relics, bestiary, upgrades, achievements
│   ├── services/                # Offline-safe API client, SaveManager & Agents SDK ChronoAgentClient
│   ├── audio/                   # Procedural Web Audio engine, 55+ SFX SoundBank, biome/phase MusicSequencer
│   ├── vfx/                     # Pooled particles, slash trails, camera rig, floating text, DPR lighting overlay
│   ├── engine/                  # Fixed-step input, collisions, unified ChronoSystem, PuzzleSystem, ProgressionSystem
│   ├── combat/                  # Player combat (Cleave/Dodge/Riposte/Rank), 10 enemies, 5 multi-phase bosses, 14 relics
│   ├── render/                  # Procedural biome tile cache, WorldRenderer, EntityRenderer, BossRenderer, MinimapRenderer
│   ├── ui/                      # Title, HUD, TouchControls, Dialogue, Timeline, Forge, Codex, Leaderboard, ChronoNexusModal
│   ├── game/                    # GameController integrating all subsystems into a 60fps loop
│   ├── styles/                  # Design tokens & responsive desktop/portrait/landscape CSS
│   └── main.ts                  # Bootstrap entry point
└── tests/                       # 7 Vitest suites (65 tests) + opaque-box E2E harness
```
