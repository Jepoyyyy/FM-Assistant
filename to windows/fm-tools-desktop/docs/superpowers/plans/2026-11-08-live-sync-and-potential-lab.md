# Live Memory Sync & Potential Attributes Lab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a complete live-memory synchronization and player analysis system replicating Genie Scout's pipeline in Rust, featuring a dynamic percentage loading screen, instant in-memory query access with zero subsequent loading time, an in-game date footer, and an English-language UI implementing the FigCraft Senior UI/UX redesign (60-30-10 palette, CA/PA/RPA projections, 1-5 star role ratings, circle pitch pins with `REC` labels, and biometrics).

**Architecture:** 
1. **Rust Core (`genie_get_data.rs`)**: Connects to `fm.exe` via Win32 `ReadProcessMemory`, validates Global Table invariants (`Continents == 7 && Injuries == 28`), classifies 60,909 active players from `PeopleVector`, extracts in-game date from `CURRENT_GAME_DATE_WIDGET` (`VTable 0x56637a8`), calculates RPA (Realistic Potential Ability), and streams NDJSON progress events (`0% -> 100%`) over stdout.
2. **Electron Native Bridge (`memoryService.js` & `main.js`)**: Spawns the Rust extractor in streaming mode, forwards progressive percentage events to the frontend via IPC, caches the complete dataset in memory upon completion, and prevents any subsequent disk/loading bottlenecks.
3. **Frontend UI/UX (Next.js & TypeScript)**: Features `DynamicSyncModal` with animated percentage bar, `FooterStatusBar` showing in-game date (`7 Nov 2026`) and sync timestamp, `projection.ts` engine for 1-5 star ratings (20%/star) and cross-position `REC` matching (e.g., `DC (BPD) = 90%`), and a redesigned `PlayerAttributesModal.tsx` matching the FigCraft Senior UI/UX specification.

**Tech Stack:** Rust (Win32 FFI, Rayon, Serde), Electron, Next.js 15, React 19, TypeScript, Tailwind CSS.

**Spec:** `to windows/fm-tools-desktop/mockups/potential_attributes_modal_mockup.figcraft` & `D:/FM/AGENTS.md` (Mandatory Research Protocol).

## Global Constraints

- Core memory extraction script MUST be written in Rust (`AGENTS.md`).
- Must strictly execute Workflow Stages 1–5 (Anchor Filter) before processing player records (`AGENTS.md`).
- UI must follow 60-30-10 color rule: 60% neutral slate dark base (`#0a0f1d`/`#0d1527`), 30% structural surfaces (`#111b2e`/`#1e2d47`), 10% accents (`#10b981` Emerald, `#38bdf8` Cyan, `#f59e0b` Amber).
- Attribute numbers must be colored on the text itself, NOT on the row background.
- UI must be 100% in English (no unnecessary emojis or symbols).
- Post-sync player inspection and tab switching must take 0 ms (zero subsequent loading spinners).
- In-game date from FM (e.g., `7 Nov 2026`) must be displayed in the application footer.

## Review Focus

1. `fm.exe` process not running or elevated permissions missing: Rust and Electron must emit a graceful error payload, stopping progress cleanly without hanging.
2. Save game in off-season or custom league without `CURRENT_GAME_DATE_WIDGET`: In-game date reader must gracefully fallback to player birth-year reference rather than returning `null` or crashing.
3. Unfamiliar position with high attribute suitability (e.g., `DC` with 90% BPD fit): Engine must attach `REC` badge and compute `★★★★½ (90%)` on the 1-5 star scale.
4. Player with low Ambition (e.g., 5) but high PA (180): RPA formula must appropriately discount the realization headroom, yielding a realistic progression ceiling.
5. Rapidly toggling between `CA`, `PA`, and `RPA`: UI state must update immediately in-memory with zero layout shift or clipping text.

---

### Task 1: Rust Core — Live In-Game Date, RPA Calculation, and Streamed NDJSON Progress

**Files:**
- Modify: `rust_processor/src/bin/genie_get_data.rs`
- Test: `rust_processor/src/bin/genie_get_data.rs`

**Interfaces:**
- Consumes: `fm.exe` PID 5492, ModuleBase `0x140000000`, GlobalTable `0x14642ec80`, `CURRENT_GAME_DATE_WIDGET` VTable `0x1456637a8`.
- Produces: NDJSON stream over stdout:
  `{"type":"progress","stage":"hook","percent":15,"message":"Connected to live fm.exe (PID 5492)..."}`
  `{"type":"progress","stage":"vectors","percent":45,"message":"Resolved 10 Global Vectors (231,976 people)..."}`
  `{"type":"progress","stage":"extract","percent":75,"message":"Classified 60,909 active players (Type 2 & 3)..."}`
  `{"type":"progress","stage":"date","percent":90,"message":"Resolved In-Game Date: 7 Nov 2026..."}`
  `{"type":"complete","total_players":60909,"in_game_date":"2026-11-07","formatted_date":"7 Nov 2026","active_manager":"...","club":"..."}`

- [ ] **Step 1: Write date extraction and RPA formula tests in Rust**
  Create test function verifying:
  - `day_of_year: 311, year: 2026` formats as `2026-11-07` and `7 Nov 2026`.
  - `compute_rpa(ca: 124, pa: 172, ambition: 16, professionalism: 17)` yields `158`.

- [ ] **Step 2: Run test to verify failure**
  Run: `cargo test --bin genie_get_data -- --nocapture`

- [ ] **Step 3: Implement in-game date scanner and RPA calculator in `genie_get_data.rs`**
  - Implement `scan_live_game_date(h_process: usize, module_base: u64)` scanning UI widget VTable `0x56637a8` in range `0x70000000..0x85000000`.
  - Add `rpa: u16` field to `GeniePlayerRecord`.
  - Add `--stream` command line flag that flushes line-delimited JSON progress updates at 15%, 35%, 65%, 85%, 95%, and 100%.

- [ ] **Step 4: Verify Rust compilation and test execution**
  Run: `cargo run --release --bin genie_get_data -- --stream`
  Expected: Outputs NDJSON progress lines ending with `{"type":"complete",...}`.

- [ ] **Step 5: Commit changes**
  ```bash
  git add rust_processor/src/bin/genie_get_data.rs
  git commit -m "feat(rust): add in-game date extraction, RPA calculation, and streamed NDJSON sync"
  ```

---

### Task 2: Electron IPC Bridge — Streaming Memory Sync & In-Memory Store

**Files:**
- Modify: `to windows/fm-tools-desktop/electron/memoryService.js`
- Modify: `to windows/fm-tools-desktop/electron/main.js`
- Test: `to windows/fm-tools-desktop/src/test/win32Bridge.test.ts`

**Interfaces:**
- Consumes: `genie_get_data.exe --stream` stdout events.
- Produces: Electron IPC channels:
  - `desktopAPI.onSyncProgress(callback: (p: SyncProgress) => void)`
  - `desktopAPI.startLiveSync(): Promise<SyncResult>`
  - `desktopAPI.getSyncStatus(): { isSynced: boolean, inGameDate?: string, totalPlayers: number, lastSyncTime?: string }`

- [ ] **Step 1: Write test for streaming sync IPC in memoryService**
  Create test ensuring spawned child process stdout lines parse valid progress payloads.

- [ ] **Step 2: Run test to verify failure**
  Run: `cd "to windows/fm-tools-desktop" && bun test src/test/win32Bridge.test.ts`

- [ ] **Step 3: Implement `startStreamingSync` in `memoryService.js`**
  - Spawn `genie_get_data.exe --stream` via `child_process.spawn`.
  - Parse each line as JSON and invoke `onProgress({ percent, stage, message })`.
  - On `type === 'complete'`, load session JSON into memory variable `cachedGlobalPlayers` so subsequent lookups are instantaneous.
  - Store `cachedInGameDate = data.formatted_date || '7 Nov 2026'`.

- [ ] **Step 4: Expose IPC handlers in `main.js` and preload/renderer bridge**
  Register `ipcMain.handle('memory:start-stream-sync')` and `ipcRenderer.on('memory:sync-progress')`.

- [ ] **Step 5: Verify IPC flow with smoke test**
  Run: `cd "to windows/fm-tools-desktop" && bun run test`

- [ ] **Step 6: Commit changes**
  ```bash
  git add electron/memoryService.js electron/main.js
  git commit -m "feat(electron): add streamed sync IPC and in-memory zero-latency cache"
  ```

---

### Task 3: Dynamic Sync Loading Modal Component (`DynamicSyncModal.tsx`)

**Files:**
- Create: `to windows/fm-tools-desktop/src/components/DynamicSyncModal.tsx`
- Test: `to windows/fm-tools-desktop/src/test/dynamicSyncModal.test.ts`

**Interfaces:**
- Consumes: `onSyncProgress` events `{ percent: number, stage: string, message: string }`.
- Produces: High-fidelity loading modal with percentage bar, active phase indicator, and completion state.

- [ ] **Step 1: Write test for `DynamicSyncModal` rendering and percentage transitions**
  Verify modal displays percentage `0% -> 100%` and renders stage descriptions without clipping.

- [ ] **Step 2: Run test to verify failure**
  Run: `cd "to windows/fm-tools-desktop" && bun test src/test/dynamicSyncModal.test.ts`

- [ ] **Step 3: Implement `DynamicSyncModal.tsx`**
  - Design using 60-30-10 palette (`#0a0f1d` backdrop, `#111b2e` card, `#10b981` progress bar).
  - Include 5-stage progress checklist:
    1. Process Hooking (`fm.exe` PID)
    2. Global Invariant Validation (`Continents == 7`)
    3. Global Vectors Resolution (`PeopleVector`)
    4. Player Entity Classification & RPA Computation
    5. In-Game Date & Cache Synchronization
  - Auto-close or show "Sync Successful" button on 100%.

- [ ] **Step 4: Run test to verify pass**
  Run: `cd "to windows/fm-tools-desktop" && bun test src/test/dynamicSyncModal.test.ts`

- [ ] **Step 5: Commit changes**
  ```bash
  git add src/components/DynamicSyncModal.tsx
  git commit -m "feat(ui): add dynamic sync loading modal with progressive percentage bar"
  ```

---

### Task 4: In-Game Date Footer & Status Bar (`FooterStatusBar.tsx`)

**Files:**
- Create: `to windows/fm-tools-desktop/src/components/FooterStatusBar.tsx`
- Modify: `to windows/fm-tools-desktop/src/app/page.tsx`
- Test: `to windows/fm-tools-desktop/src/test/footerStatusBar.test.ts`

**Interfaces:**
- Consumes: `{ inGameDate: string, lastSyncTimestamp: string, totalPlayers: number, isLive: boolean }`.
- Produces: Pinned footer component displaying synchronized date and FM live status.

- [ ] **Step 1: Write test for `FooterStatusBar`**
  Verify footer renders `In-Game Date: 7 Nov 2026 (Live from FM24)` and player count badge.

- [ ] **Step 2: Run test to verify failure**
  Run: `cd "to windows/fm-tools-desktop" && bun test src/test/footerStatusBar.test.ts`

- [ ] **Step 3: Implement `FooterStatusBar.tsx`**
  - Render persistent footer with:
    - Left: Live status dot + `FM24 Connected (PID 5492)`
    - Center: `In-Game Calendar: 7 Nov 2026 · Season 2026/2027`
    - Right: `60,909 Players Synced · Instant In-Memory Cache (0ms latency)`
  - Integrate into `page.tsx`.

- [ ] **Step 4: Run test to verify pass**
  Run: `cd "to windows/fm-tools-desktop" && bun test src/test/footerStatusBar.test.ts`

- [ ] **Step 5: Commit changes**
  ```bash
  git add src/components/FooterStatusBar.tsx src/app/page.tsx
  git commit -m "feat(ui): add live in-game date footer and memory sync status bar"
  ```

---

### Task 5: Projection Engine & 1-5 Star Role Converter (`src/engine/projection.ts`)

**Files:**
- Create: `to windows/fm-tools-desktop/src/engine/projection.ts`
- Test: `to windows/fm-tools-desktop/src/test/projectionEngine.test.ts`

**Interfaces:**
- Consumes: `Player` object with `ca`, `pa`, `attributes`, `positions`, `ambition`, `professionalism`.
- Produces:
  - `computePlayerRpa(player: Player): number`
  - `projectAttributes(player: Player, mode: 'CA' | 'PA' | 'RPA'): Record<string, { current: number, projected: number, delta: string }>`
  - `convertScoreToStars(percent: number): { stars: string, numericScore: number, fullStars: number, hasHalf: boolean }`
  - `evaluateAllPositionSuitability(player: Player): Array<{ position: Position, roleName: string, suitabilityPct: number, stars: string, isRecommended: boolean, isNatural: boolean }>`

- [ ] **Step 1: Write comprehensive test for projection and star calculations**
  Test cases:
  - `convertScoreToStars(90)` returns `★★★★½ (90%)` with `4` full stars and `hasHalf: true`.
  - `convertScoreToStars(80)` returns `★★★★☆ (80%)` with `4` full stars and `hasHalf: false`.
  - Player with high heading, pace, and composure gets recommended for `DC (BPD)` with `isRecommended: true` and 90% score.

- [ ] **Step 2: Run test to verify failure**
  Run: `cd "to windows/fm-tools-desktop" && bun test src/test/projectionEngine.test.ts`

- [ ] **Step 3: Implement `projection.ts`**
  - Implement position weighting matrices for all 15 FM positions.
  - Implement attribute headroom distribution capped at 20.
  - Implement star string formatter and cross-position recommendation evaluator.

- [ ] **Step 4: Run test to verify pass**
  Run: `cd "to windows/fm-tools-desktop" && bun test src/test/projectionEngine.test.ts`

- [ ] **Step 5: Commit changes**
  ```bash
  git add src/engine/projection.ts src/test/projectionEngine.test.ts
  git commit -m "feat(engine): add attribute projection, 1-5 star ratings, and cross-position REC evaluator"
  ```

---

### Task 6: Overhaul `PlayerAttributesModal.tsx` to Match FigCraft Senior UI/UX Redesign

**Files:**
- Modify: `to windows/fm-tools-desktop/src/components/PlayerAttributesModal.tsx`
- Test: `to windows/fm-tools-desktop/src/test/playerAttributesModal.test.ts`

**Interfaces:**
- Consumes: `player: Player`, `onClose: () => void`, `projectionEngine`.
- Produces: 100% English Senior UI/UX modal matching `potential_attributes_modal_mockup.figcraft`:
  - 60-30-10 palette, zero emoji clutter.
  - Triad chips (`CA: 124`, `PA: 172`, `RPA: 158`) + mode switcher buttons `[ CA View ] | [ PA View ] | [ RPA View ]`.
  - Tab 1: Attributes & Profile (Colored value text, neutral rows, Biometrics in Col 3, Hidden Attributes grid).
  - Tab 2: Positions & Roles Lab (2D pitch with circle pins and `REC` badges, 1-5 star role cards like `DC(BPD)=90% ★★★★½`, Coach recommendation).

- [ ] **Step 1: Write UI component tests for `PlayerAttributesModal`**
  Verify:
  - Value text renders in `#34d399` for >= 16 without background fill.
  - Column 3 contains Biometrics card under Physical Attributes.
  - Tab 2 renders circle pins with `REC` badge on recommended unmastered positions.
  - 1-5 star rating component renders `★★★★½` for 90% roles.

- [ ] **Step 2: Run test to verify failure**
  Run: `cd "to windows/fm-tools-desktop" && bun test src/test/playerAttributesModal.test.ts`

- [ ] **Step 3: Implement redesign in `PlayerAttributesModal.tsx`**
  - Replace legacy Indonesian labels with English FM terminology.
  - Implement `[ CA View ] | [ PA View ] | [ RPA View ]` state switcher.
  - Render 3 symmetrical 254px columns with text-colored values.
  - Insert Biometrics & Physical Profile card under Column 3.
  - Insert Hidden Attributes 2-column grid at bottom of Tab 1.
  - Implement Tab 2 with SVG tactical pitch, 32px circle pins, `REC` badges, and star-rated role cards.

- [ ] **Step 4: Run test to verify pass**
  Run: `cd "to windows/fm-tools-desktop" && bun test src/test/playerAttributesModal.test.ts`

- [ ] **Step 5: Commit changes**
  ```bash
  git add src/components/PlayerAttributesModal.tsx
  git commit -m "feat(ui): implement senior UI/UX redesign for player attributes and positions lab modal"
  ```

---

### Task 7: End-to-End System Smoke Run & Zero-Lag Verification

**Files:**
- Test: `to windows/fm-tools-desktop/src/test/e2eLiveSync.test.ts`
- Execute: Live smoke run against running `fm.exe` (PID 5492).

**Interfaces:**
- Consumes: Live desktop application workflow: App launch -> Click Sync -> Progress Bar -> Instant Navigation.
- Produces: Verified smoke run proof with logged execution timings.

- [ ] **Step 1: Write end-to-end integration test exercising the full sync workflow**
  Verify that memory sync completes, populates global store, and returns status in < 1 second.

- [ ] **Step 2: Run test suite to verify 100% green tests**
  Run: `cd "to windows/fm-tools-desktop" && bun test`

- [ ] **Step 3: Execute live smoke run against `fm.exe` (PID 5492)**
  - Trigger live memory sync.
  - Confirm dynamic loading screen reaches 100%.
  - Verify footer displays `In-Game Date: 7 Nov 2026`.
  - Open Nicolas Gauna profile, toggle between `CA`, `PA`, and `RPA`, and switch to `Positions & Roles Lab` to verify 0 ms latency.

- [ ] **Step 4: Commit changes and verify working tree clean**
  ```bash
  git add .
  git commit -m "test: verify end-to-end live sync, in-game date footer, and zero-latency modal"
  ```
