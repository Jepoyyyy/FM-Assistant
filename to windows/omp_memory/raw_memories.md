# Raw Memories

## 01a163a9-8997-7230-8ba6-ac2333a00d41
updated_at: 1792691967
When reading FM24 live squad/formation data from memory:
1. Pitch Coordinates Calibration: FM24 tactical memory stores raw grid coordinates (X: 0–20, Y: 0–6). If mapped directly without scaling, positions bunch in the top-left corner. Calibrate and scale these grid points to the UI pitch boundaries (e.g. 10% to 90% width/height).
2. Slot Player ID Alignment: Ensure the generated `player.id` (e.g., `live-slot-100`) matches the tactical slot's `assignedPlayerId` precisely. Mismatches cause starting XI players to default into substitute/reserve lists while pitch slots show empty '+' indicators.

## 01a16405-0fd6-7007-b796-4e2b65a61635
updated_at: 1792679962
## FM24 Memory Dump Workflow (Dual-Boot Linux/Windows)
- Target file: `/home/jepoy/Documents/FM/fm-tools-desktop.zip`.
- Workflow for running native Windows memory dumper:
  1. Transfer `fm-tools-desktop.zip` to Windows via USB, shared drive, or cloud.
  2. Extract files on Windows and install Bun (`powershell -c "irm bun.sh/install.ps1 | iex"`).
  3. Run PowerShell as Administrator, execute `bun install`, then `bun run build:electron`.
  4. Launch Football Manager 2024 and load the save game.
  5. Execute `bun scripts/dumpFmMemory.mjs` to scan process memory and generate `fm_memory_dump.json` containing `PeopleOffset` and `TeamOffset`.
  6. Retrieve `fm_memory_dump.json` and console outputs to inspect raw byte layout and verify player attributes against in-game data.

## 01a15771-952b-7776-9c41-2d4b88c9917c
updated_at: 1792576688
### OMP Parallel Orchestrator Pipeline Design
- **Pipeline Stages**: Enforces a strict stage progression: `[Setup & Discovery] -> [Contract Lock] -> [Parallel Dev] -> [Integration]`. `Contract Lock` must complete before `Parallel Dev` runs to prevent contract/schema drift.
- **Worker Isolation & Scoping**: Each subagent worker runs with explicit directory isolation (e.g. `src/frontend/components/FeatureA/**` vs `src/backend/controllers/featureA/**`) to prevent merge conflicts.
- **Terminal UI/Monitor Elements**:
  1. Pipeline Stage status indicator.
  2. Worker progress matrix showing agent name, task description, progress percentage/bar, and locked file scope.
  3. Real-time event log streaming contract updates and milestone events.

## 01a13fe0-43b9-7273-9677-0945a6cbc457
updated_at: 1792328652
Project: /home/jepoy/portfolio/FM TOOLS DESKTOP
- Configured `electron-builder` to target Windows distributions (`package:win` script).
- Packaged builds output to `dist/`, including portable zip `FM24 Tactical Workbench-1.0.0-win.zip` / `win-unpacked/` containing `FM24 Tactical Workbench.exe`.
- Documented end-user setup and installer generation instructions in `WINDOWS_INSTALL_GUIDE.md`.

## 01a14940-15df-75be-bb7f-bfa070bb0d31
updated_at: 1792233153
Target Aesthetic & Design Rules (agenticskills.io style):
- Aesthetic: Utilitarian, Neo-Brutalist / Editorial Technical, developer-first.
- Geometry: Strict 0px border radius across all components (`rounded-none`). No pills, circles, or rounded buttons/cards.
- Color Palette: Monochrome high-contrast foundation with a single accent color.
  - Backgrounds: `#ffffff` (light), `#fafafa` (subtle light), `#0a0a0a` (dark terminal/footer).
  - Text: Primary `#0a0a0a` or `#171717`, secondary `#6b6b6b`, muted `#9a9a9a`.
  - Borders: Light dividers `#e5e5e5` or `#f0f0f0`, dark borders `#0a0a0a`.
  - Accent: High-visibility orange (`#ff5722` or `#f97316`) for primary interactive states, badges, and highlights.
- Borders: Hairline 1px solid borders (`border border-[#e5e5e5]` or `border-[#0a0a0a]`). Grid-like structural containers with visible 1px separators.
- Typography: Dual font hierarchy.
  - Technical labels, tags, breadcrumbs, metrics, timestamps, and codes: Monospace (`font-mono`), uppercase, tracking-wide/wider, small (`text-[10px]` to `text-xs`).
  - Body & Headlines: Clean grotesque sans-serif (`Geist Sans` or `Inter`), tightly tracked titles (`tracking-tight`).
- Shadows: Zero blur soft shadows. Either flat `shadow-none` or sharp hard offset drop-shadows (e.g., `shadow-[2px_2px_0px_#0a0a0a]`).
- Anti-Patterns: No gradients, no soft blurred shadows, no rounded corners (`rounded-*`), no decorative serif fonts.

## 01a143b6-32c5-765e-8ee0-bc15f1040e99
updated_at: 1792147939
The Avantrade report project path on the local system is located at `/home/jepoy/APP-INDIVARA/OJT_AVANTRADE/FULL_Avantrade/avantrade-report`.
