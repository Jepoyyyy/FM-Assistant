<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# FM24 Tactical Workbench & Live Memory Reader Guidelines

## Live Memory Architecture & Reverse Engineering Knowledge
When continuing work on the FM24 Live Memory Reader, Win32 FFI, or in-game tactic sync:
1. **Read the Specification first:** `docs/FM24_LIVE_MEMORY_SPECIFICATION.md` contains the verified memory offsets, build tables, vector layouts, and player struct maps.
2. **Read the Implementation Plan:** `docs/superpowers/plans/2026-10-22-fm24-live-memory-sync.md`.
3. **Critical Invariants:**
   - Target process: `fm.exe` 64-bit (`OpenProcess` + `ReadProcessMemory` via `koffi`).
   - Tactis vector lives at `TargetTableAddress - 0x70` (3 active club tactics).
   - Pitch coordinates from FM24 are grid based (X: 0–20, Y: 0–6) and MUST be scaled to pitch percentage (10%–90%).
   - `player.id` MUST match `slot.assignedPlayerId` precisely so starting XI players appear inside their pitch board circles.
   - Desktop runtime: `bun run build:electron && next build && electron .`.
