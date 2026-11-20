# Project: FM24 Assistant Helper Phase 1 Pilot

## Architecture
The system is built as a Tauri v2 desktop application linking an embedded Rust backend (`src-tauri`) with a high-density React 19 / Tailwind CSS v4 frontend (`src`).

- **Memory Ingestion Tier (`src-tauri/src/fm_core/scanner.rs`, `player_parser.rs`, `database.rs`, `calendar.rs`)**:
  - Win32 `ReadProcessMemory` adhering strictly to Tahap 1–5 Anchor Filter in `D:\FM\AGENTS.md`.
  - Invariant validation: `Continents == 7 && Injuries == 28`.
  - Extracts 266k entities from `PeopleVector` (offset `0xB8`), classifies Type 2 (Pure Player: `0xEE78`, `0x41D8`, `0xCE28`, `0x8778`) and Type 3 (Player-Staff: `0xECB8`, `0xEC98`, `0x45B8`, `0xCC08`, `0x8138`), discarding ~193k non-player heap noise entities.
  - Resolves active human manager (`Manuel Zefanya Pardede Jepoy`) and active club (`Paris FC`) dynamically.
  - Probes in-game calendar binary `DateStruct` (`30 Jun 2024`) via 5-point heap scan.
  - Indexes 72,686 active players with accurate age (`person_buf[0x44..0x48]`), 54 attribute slot offsets, and contract club into in-memory SQLite (`InMemoryPlayerDb`).
- **Domain Intelligence Tier (`src-tauri/src/fm_core/match_intel.rs`, `development.rs`)**:
  - `match_intel.rs`: Opponent fixture resolution (<200ms), 5 vulnerability vector rules, automated Opposition Instructions (OIs) cheatsheet, and Elo CA-based tactical decision logic ($\Delta \ge 15\%$ overhaul threshold).
  - `development.rs`: Raw hidden attributes decoding (`+0x78..+0x7F`, `+0x243`, `+0x246`, `+0x247`), deterministic RPA computation (`compute_rpa`), dynamic 3-state mentoring allocation (groups, contamination guard, 3 veteran transfer targets), and loan watchdog (<5 starts, age 18–21).
- **Tauri IPC Bridge Tier (`src-tauri/src/lib.rs`, `src/bridge/tauriDesktopApi.ts`)**:
  - Registers `cmd_get_next_match_intel`, `cmd_get_squad_development_radar`, `cmd_get_mentoring_blueprint`, `cmd_get_in_game_date`.
  - Type-safe IPC bridge with browser mock fallbacks enabling standalone development and headless Vitest testing.
- **Presentation Tier (`src/pages/MatchIntelPage.tsx`, `DevelopmentPage.tsx`, `App.tsx`, `Header.tsx`)**:
  - High-density Neo-Brutalist UI layout matching FM assistant aesthetic.
  - Safe async clipboard handling with fallback, empty-state containers, optional chaining, and name truncation.
  - Zero-regression route isolation: loaded via `React.lazy()`; independent localStorage keys.
- **Test & Verification Tier (`src/test/`, `cargo test`)**:
  - 6 pure Rust unit tests passing 100% (`cargo test --bin app`).
  - 167 Vitest tests passing 100% across 35 test files (`bun run test`).
  - Production bundle builds in <4s with zero errors (`bun run build`).
  - Concrete executable live testcases (LIVE-01 through LIVE-08) verified against running `fm.exe` (PID 12532).

---

## Feature Inventory
| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | Opponent Fixture Auto-Detection | Auto-detects opponent club ID and match date from live RAM in <200ms | Phase 1 Pilot | Survey (F3) |
| 2 | 5 Vulnerability Vectors | Slow defenders, pressing blunder, aerial mismatch, one-footed flank, flank vacuum | Phase 1 Pilot | Survey (F4) |
| 3 | Automated OIs Cheatsheet | Player-specific instructions with tactical reasoning and copy-to-clipboard | Phase 1 Pilot | Survey (F5) |
| 4 | Hybrid Tactical Decision Logic | Surgical Tweaks vs Structural Overhaul Alert (orange banner when delta >= 15%) | Phase 1 Pilot | Survey (F6) |
| 5 | Raw Hidden Attributes Decoding | Exact integer values for Professionalism, Ambition, Consistency, Injury Proneness, CA, PA | Phase 1 Pilot | Survey (F7) |
| 6 | Deterministic RPA Calculation | Age-factored formula with 60% Prof / 40% Ambition work ethic | Phase 1 Pilot | Survey (F8) |
| 7 | Dynamic Mentoring Allocation | 1:2-3 mentor:mentee allocation, contamination guard, 3 veteran transfer suggestions | Phase 1 Pilot | Survey (F9/F10) |
| 8 | Playing Time Watchdog & Loan Alert | Loan alert for ages 18-21 with <5 starts, and role-specific CA focus advice | Phase 1 Pilot | Survey (F11) |
| 9 | Zero-Regression Route Isolation | Protects `/`, `/database`, `/player-matrix` using React lazy routing & separate storage | Phase 1 Pilot | Survey (Architect §2.3) |
| 10 | Executable Live Verification Testcases | Concrete step-by-step testcases against running FM24 game (PID 12532) | Phase 1 Pilot | Survey (QA §5) |

---

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| 1 | Phase 1 Pilot Implementation | Rust backend algorithms, IPC commands, frontend types, bridge, pages, route isolation, unit tests | Survey completed | DONE |
| 2 | Phase 1 Verification & Live Testcases | Reviewer verification, adversarial challenger, forensic audit, executable live testcases | Milestone 1 | DONE |

---

## Interface Contracts

### 1. Tauri IPC Commands (`src-tauri/src/lib.rs`)
- `cmd_get_next_match_intel(db: State<'_, InMemoryPlayerDb>) -> Result<OpponentExploits, String>`
- `cmd_get_squad_development_radar(db: State<'_, InMemoryPlayerDb>, club_id: Option<u32>) -> Result<Vec<PlayerDevelopmentRecord>, String>`
- `cmd_get_mentoring_blueprint(db: State<'_, InMemoryPlayerDb>, club_id: Option<u32>) -> Result<MentoringBlueprint, String>`
- `cmd_get_in_game_date() -> Result<GameDateInfo, String>`

### 2. Frontend Desktop API (`src/bridge/tauriDesktopApi.ts`)
- `getNextMatchIntel(): Promise<OpponentExploits>`
- `getSquadDevelopmentRadar(clubId?: number): Promise<PlayerDevelopmentRecord[]>`
- `getMentoringBlueprint(clubId?: number): Promise<MentoringBlueprint>`

### 3. Route Map (`src/App.tsx`)
- `/` -> `TacticsPage` (Lazy) [Existing, Untouched]
- `/database` -> `DatabasePage` (Lazy) [Existing, Untouched]
- `/player-matrix` -> `PlayerLabPage` (Lazy) [Existing, Untouched]
- `/match-intel` -> `MatchIntelPage` (Lazy) [New, Verified]
- `/development` -> `DevelopmentPage` (Lazy) [New, Verified]

---

## Code Layout
- `src-tauri/src/fm_core/types.rs`: Data Transfer Objects (DTOs) with `#[serde(rename_all = "camelCase")]`.
- `src-tauri/src/fm_core/match_intel.rs`: Module 1 domain algorithms and unit tests.
- `src-tauri/src/fm_core/development.rs`: Module 2 domain algorithms (RPA, mentoring, loan watchdog) and unit tests.
- `src-tauri/src/fm_core/player_parser.rs`: Hidden attributes, dynamic age decoding, attribute offsets, Tahap 5 VTable filter.
- `src-tauri/src/fm_core/calendar.rs`: Fast 5-point live date probe and season calculation.
- `src-tauri/src/fm_core/scanner.rs`: Active human manager and club resolution.
- `src-tauri/src/fm_core/mod.rs`: Module exports.
- `src-tauri/src/lib.rs`: Tauri command registration and handlers.
- `src/types/assistant.ts`: TypeScript interfaces matching Rust DTOs.
- `src/bridge/tauriDesktopApi.ts`: Desktop API wrapper with browser fallback mocks.
- `src/pages/MatchIntelPage.tsx`: Module 1 UI (Opponent card, OIs table, Copy to Clipboard, Overhaul banner).
- `src/pages/DevelopmentPage.tsx`: Module 2 UI (Wonderkid radar table, Mentoring blueprint board, empty states).
- `src/components/Header.tsx`: Navigation header with Match Intel and Development tabs.
- `src/App.tsx`: React Router configuration with lazy-loaded routes.
- `src/test/matchIntelPage.test.tsx`: Vitest tests for `/match-intel`.
- `src/test/developmentPage.test.tsx`: Vitest tests for `/development`.
- `src/test/assistantBridge.test.ts`: Vitest tests for desktop API bridge.
- `docs/PHASE1_LIVE_VERIFICATION_GUIDE.md`: Executable live testcases (LIVE-01 to LIVE-08) against `fm.exe`.
