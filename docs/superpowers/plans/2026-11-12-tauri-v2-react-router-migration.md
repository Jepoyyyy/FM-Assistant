# Tauri v2 + Vite + React Router Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrate the FM24 Tactical Workbench desktop application from Electron, Next.js, and Koffi FFI to a unified Tauri v2 desktop shell with a Vite + React 19 + React Router frontend and a native Win32 Rust Core backend.

**Architecture:** Replace the heavy Electron shell and Next.js static exporter with a lightweight Tauri v2 architecture. The frontend runs as a pure Single-Page Application (SPA) bundled by Vite and navigated via React Router, communicating with Rust via Tauri IPC commands and streaming events. The Rust Core executes direct Win32 API memory reading, Rayon parallel parsing of 61.500+ players, in-memory SQLite querying, and transactional memory modification without Node.js or temporary disk JSON files.

**Tech Stack:** Tauri v2, Rust (edition 2024, Rayon, Rusqlite, Serde), React 19, React Router v7, Vite 6, Tailwind CSS v4, Lucide React, @tanstack/react-virtual, Win32 API (`windows-sys` / `kernel32`).

**Spec:** `docs/superpowers/specs/2026-11-12-tauri-v2-react-router-migration-design.md`  
**Contract Reference:** `docs/TAURI_V2_INTEGRATION_CONTRACT.md`

---

## Global Constraints

- Platform Target: 64-bit Windows (Windows 10/11) targeting active `fm.exe`.
- Memory Privileges: Default to `PROCESS_VM_READ | PROCESS_QUERY_INFORMATION`; only elevate to `PROCESS_VM_WRITE | PROCESS_VM_OPERATION` inside isolated memory modifier transactions.
- Mandatory Invariant Guardrail: Verify `Continents == 7 && Injuries == 28` before any memory scan or write; abort with error if mismatched.
- Virtual Windowing Mandator: Render at most 40 DOM table rows simultaneously using `@tanstack/react-virtual`.
- Zero Node.js / Electron remnants: The final Tauri production executable must not depend on Node.js, Electron, or temporary disk files.
- UI Design Continuity: Maintain strict *Neo-Brutalist* design tokens (`rounded-none`, 1px solid hairline dividers, monochrome palette with `#ff5722` / `#f97316` accents).

## Review Focus

1. **Process Disconnect / Game Restart Mid-Session**: If `fm.exe` closes or restarts while the UI is open, IPC commands must return structured errors (`Err(FmError::ProcessNotFound)`) rather than panicking or crashing WebView2.
2. **Double-Invariant Check Failure**: If a new FM patch changes the Global Table layout or a non-FM process shares the name, the invariant check must trigger immediately, reject the memory read, and prevent corrupt memory dereferencing.
3. **SQLite In-Memory Query with Empty or Boundary Filters**: Querying players with edge-case combinations (e.g. `minCa = 195`, `position = "GK"`, `maxAge = 19`) must return empty results safely without SQL syntax errors or pagination overflows.
4. **Memory Write Protection Boundary**: Modifying club finances or player condition must restore the original `VirtualProtectEx` protection flags even if `WriteProcessMemory` fails mid-transaction.
5. **Route Navigation under Tauri Local Origin**: Switching between `/`, `/database`, and `/player-matrix` in React Router must function seamlessly under Tauri WebView2 local protocol without triggering 404s or blank screens.

---

### Task 1: Scaffolding Vite + React Router & Package Cutover

**Files:**
- Create: `to windows/fm-tools-desktop/vite.config.ts`
- Create: `to windows/fm-tools-desktop/index.html`
- Create: `to windows/fm-tools-desktop/src/main.tsx`
- Create: `to windows/fm-tools-desktop/src/App.tsx`
- Modify: `to windows/fm-tools-desktop/package.json`
- Test: `to windows/fm-tools-desktop/src/test/viteBuild.test.ts`

**Interfaces:**
- Consumes: Existing React components (`PitchBoard`, `PlayerAttributesModal`, `SquadListPanel`).
- Produces: Vite build configuration and root React Router configuration (`BrowserRouter` with routes `/`, `/database`, `/player-matrix`).

- [ ] **Step 1: Write test verifying Vite config and package scripts**

```typescript
// to windows/fm-tools-desktop/src/test/viteBuild.test.ts
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Vite and React Router Scaffolding', () => {
  it('has valid vite.config.ts and index.html entry', () => {
    const root = path.resolve(__dirname, '../..');
    expect(fs.existsSync(path.join(root, 'vite.config.ts'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'index.html'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/main.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/App.tsx'))).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd "to windows/fm-tools-desktop" && bun test src/test/viteBuild.test.ts`  
Expected: FAIL (missing files)

- [ ] **Step 3: Update `package.json` and install Vite + React Router + Tauri CLI**

Add dependencies `@vitejs/plugin-react`, `vite`, `react-router-dom@^7.0.0`, `@tauri-apps/api@^2`, `@tauri-apps/cli@^2`.  
Remove Next.js specific scripts and replace with:
`"dev": "vite"`, `"build": "vite build"`, `"preview": "vite preview"`.

- [ ] **Step 4: Create `index.html`, `vite.config.ts`, `src/main.tsx`, and `src/App.tsx`**

Configure `vite.config.ts` with React plugin, port 1420 (standard Tauri dev port), and build output to `dist/`.  
Setup `src/App.tsx` with React Router routes (`/`, `/database`, `/player-matrix`).

- [ ] **Step 5: Run test to verify it passes**

Run: `cd "to windows/fm-tools-desktop" && bun test src/test/viteBuild.test.ts`  
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add "to windows/fm-tools-desktop/vite.config.ts" "to windows/fm-tools-desktop/index.html" "to windows/fm-tools-desktop/src/main.tsx" "to windows/fm-tools-desktop/src/App.tsx" "to windows/fm-tools-desktop/package.json"
git commit -m "feat(desktop): scaffold Vite and React Router setup"
```

---

### Task 2: Page Migration & Desktop API Adapter (Tauri Bridge)

**Files:**
- Create: `to windows/fm-tools-desktop/src/pages/TacticsPage.tsx`
- Create: `to windows/fm-tools-desktop/src/pages/DatabasePage.tsx`
- Create: `to windows/fm-tools-desktop/src/pages/PlayerLabPage.tsx`
- Create: `to windows/fm-tools-desktop/src/bridge/tauriDesktopApi.ts`
- Modify: `to windows/fm-tools-desktop/src/components/Header.tsx`
- Test: `to windows/fm-tools-desktop/src/test/tauriBridge.test.ts`

**Interfaces:**
- Consumes: Next.js pages (`src/app/page.tsx`, `src/app/database/page.tsx`), `TacticSquadMatrix.tsx`.
- Produces: Pure React Router pages without Next.js imports (`next/navigation`, `next/link`), and a unified `window.desktopAPI` backed by `@tauri-apps/api/core` with browser mock fallback.

- [ ] **Step 1: Write test for Tauri bridge adapter interface**

```typescript
// to windows/fm-tools-desktop/src/test/tauriBridge.test.ts
import { describe, it, expect } from 'vitest';
import { getDesktopApi } from '../bridge/tauriDesktopApi';

describe('Tauri Desktop API Bridge', () => {
  it('exposes expected DesktopAPI methods', () => {
    const api = getDesktopApi();
    expect(typeof api.checkFmStatus).toBe('function');
    expect(typeof api.syncLiveSquad).toBe('function');
    expect(typeof api.syncLiveTactic).toBe('function');
    expect(typeof api.getAllDatabasePlayers).toBe('function');
    expect(typeof api.startStreamingSync).toBe('function');
    expect(typeof api.onSyncProgress).toBe('function');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd "to windows/fm-tools-desktop" && bun test src/test/tauriBridge.test.ts`  
Expected: FAIL

- [ ] **Step 3: Implement `src/bridge/tauriDesktopApi.ts`**

Map `window.desktopAPI` to Tauri v2:
- `checkFmStatus` -> `invoke('cmd_check_fm_status')`
- `syncLiveSquad` -> `invoke('cmd_sync_live_squad')`
- `syncLiveTactic` -> `invoke('cmd_sync_live_tactic')`
- `getAllDatabasePlayers` -> `invoke('cmd_query_scout_players', { query })`
- `startStreamingSync` -> `invoke('cmd_start_database_sync')`
- `onSyncProgress` -> `listen('fm://sync-progress')`
Provide browser fallback mock data when `window.__TAURI_INTERNALS__` is absent.

- [ ] **Step 4: Port pages to `src/pages/` and adapt navigation in `Header.tsx`**

- Move `src/app/page.tsx` to `src/pages/TacticsPage.tsx`, removing `'use client';` and Next.js router imports.
- Move `src/app/database/page.tsx` to `src/pages/DatabasePage.tsx`.
- Create `src/pages/PlayerLabPage.tsx` wrapping `TacticSquadMatrix`.
- Replace `next/link` with React Router `<Link to="...">` in `Header.tsx`.

- [ ] **Step 5: Run tests and build check**

Run: `cd "to windows/fm-tools-desktop" && bun test src/test/tauriBridge.test.ts && bun run build`  
Expected: PASS, Vite builds static assets to `dist/`.

- [ ] **Step 6: Commit**

```bash
git add "to windows/fm-tools-desktop/src/pages/" "to windows/fm-tools-desktop/src/bridge/" "to windows/fm-tools-desktop/src/components/Header.tsx"
git commit -m "feat(desktop): migrate pages to React Router and implement Tauri bridge"
```

---

### Task 3: Tauri v2 Core Scaffolding & Window Configuration

**Files:**
- Create: `to windows/fm-tools-desktop/src-tauri/Cargo.toml`
- Create: `to windows/fm-tools-desktop/src-tauri/tauri.conf.json`
- Create: `to windows/fm-tools-desktop/src-tauri/capabilities/default.json`
- Create: `to windows/fm-tools-desktop/src-tauri/src/main.rs`
- Create: `to windows/fm-tools-desktop/src-tauri/src/lib.rs`
- Test: `to windows/fm-tools-desktop/src-tauri/Cargo.toml` verification via `cargo check`

**Interfaces:**
- Consumes: Built frontend assets in `../dist`.
- Produces: Tauri v2 binary executable configuration with permissions and window initialization.

- [ ] **Step 1: Write `src-tauri/Cargo.toml` with dependencies**

Dependencies:
`tauri = { version = "2", features = [] }`, `tauri-plugin-opener = "2"`, `serde = { version = "1.0", features = ["derive"] }`, `serde_json = "1.0"`, `rayon = "1.12"`, `rusqlite = { version = "0.32", features = ["bundled"] }`, `windows-sys = { version = "0.59", features = ["Win32_System_Diagnostics_ToolHelp", "Win32_System_Memory", "Win32_System_Threading", "Win32_Foundation"] }`.

- [ ] **Step 2: Create `tauri.conf.json` and capability definitions**

Set product name `"FM24 Tactical Workbench"`, window size 1440x920 (min 1080x720), title `"Football Manager 2024 · Tactical Builder & Squad Analyzer"`, background `#090d16`.  
Set `build.beforeDevCommand: "bun run dev"`, `build.devUrl: "http://localhost:1420"`, `build.beforeBuildCommand: "bun run build"`, `build.frontendDist: "../dist"`.  
Set security capability in `capabilities/default.json` allowing core window and event permissions.

- [ ] **Step 3: Create initial `src-tauri/src/main.rs` and `lib.rs`**

Bootstrap Tauri application with `tauri::Builder::default()`.

- [ ] **Step 4: Verify cargo compilation**

Run: `cd "to windows/fm-tools-desktop/src-tauri" && cargo check`  
Expected: `Finished dev profile [unoptimized + debuginfo]` without errors.

- [ ] **Step 5: Commit**

```bash
git add "to windows/fm-tools-desktop/src-tauri/"
git commit -m "feat(tauri): scaffold Tauri v2 configuration and Rust crate"
```

---

### Task 4: Rust FM Core - Win32 Driver & Invariant Guardrail

**Files:**
- Create: `to windows/fm-tools-desktop/src-tauri/src/fm_core/mod.rs`
- Create: `to windows/fm-tools-desktop/src-tauri/src/fm_core/driver.rs`
- Create: `to windows/fm-tools-desktop/src-tauri/src/fm_core/scanner.rs`
- Create: `to windows/fm-tools-desktop/src-tauri/src/fm_core/calendar.rs`
- Create: `to windows/fm-tools-desktop/src-tauri/src/fm_core/types.rs`
- Test: `to windows/fm-tools-desktop/src-tauri/src/fm_core/scanner_test.rs`

**Interfaces:**
- Consumes: Win32 API functions (`OpenProcess`, `ReadProcessMemory`, `CreateToolhelp32Snapshot`).
- Produces: `ProcessStatus`, `GameDateInfo`, and invariant verification functions.
- Tauri Commands: `cmd_check_fm_status`, `cmd_attach_fm_process`, `cmd_get_in_game_date`.

- [ ] **Step 1: Write unit tests for RVA resolution and invariant validation logic**

```rust
// src-tauri/src/fm_core/scanner_test.rs
#[test]
fn test_invariant_check() {
    assert!(is_invariant_valid(7, 28));
    assert!(!is_invariant_valid(6, 28));
    assert!(!is_invariant_valid(7, 27));
}

#[test]
fn test_date_struct_season_calculation() {
    let date_august = calculate_season(216, 2027); // 4 August 2027
    assert_eq!(date_august.active_season, "2027/2028");
    let date_may = calculate_season(130, 2027); // 10 May 2027
    assert_eq!(date_may.active_season, "2026/2027");
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd "to windows/fm-tools-desktop/src-tauri" && cargo test fm_core::scanner_test`  
Expected: FAIL (missing module)

- [ ] **Step 3: Implement `driver.rs`, `scanner.rs`, `calendar.rs`, and `types.rs`**

- `driver.rs`: Safe wrapper around `OpenProcess` (`PROCESS_VM_READ | PROCESS_QUERY_INFORMATION`) and `ReadProcessMemory`.
- `scanner.rs`: Process detection for `fm.exe`, module base discovery, and table RVA lookup for Steam 24.4.2/24.4.1 (`0x642ec80`), 24.2.0 (`0x642cc70`), Epic (`0x6458720`), GamePass (`0x63c8a60`). Double-invariant check (`Continents == 7 && Injuries == 28`). Active human manager auto-detection.
- `calendar.rs`: Read internal `DateStruct = [uint16 dayOfYear, uint16 year]` and calculate European football calendar season string.
- `types.rs`: Serde-serializable structs matching contract Section 3.1 & 5.3.

- [ ] **Step 4: Register Tauri commands in `lib.rs` and verify tests pass**

Add `cmd_check_fm_status`, `cmd_attach_fm_process`, `cmd_get_in_game_date` to `invoke_handler![]`.  
Run: `cd "to windows/fm-tools-desktop/src-tauri" && cargo test`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add "to windows/fm-tools-desktop/src-tauri/src/fm_core/" "to windows/fm-tools-desktop/src-tauri/src/lib.rs"
git commit -m "feat(tauri): implement Win32 driver, scanner and calendar engine"
```

---

### Task 5: Rust FM Core - Tactic Scanner & Live Squad Engine

**Files:**
- Create: `to windows/fm-tools-desktop/src-tauri/src/fm_core/tactic_parser.rs`
- Modify: `to windows/fm-tools-desktop/src-tauri/src/fm_core/mod.rs`
- Modify: `to windows/fm-tools-desktop/src-tauri/src/lib.rs`
- Test: `to windows/fm-tools-desktop/src-tauri/src/fm_core/tactic_test.rs`

**Interfaces:**
- Consumes: Target table address from `scanner.rs`.
- Produces: `LiveTacticResponse`, `LiveTacticSlot` (with scaled pitch X/Y coordinates 10%–90%), and active club squad reader.
- Tauri Commands: `cmd_sync_live_tactic`, `cmd_sync_live_squad`.

- [ ] **Step 1: Write unit tests for pitch coordinate scaling and mentality mapping**

```rust
// src-tauri/src/fm_core/tactic_test.rs
#[test]
fn test_pitch_scaling() {
    // Grid X: 0 - 20 -> 10.0% - 90.0%
    assert_eq!(scale_pitch_x(0), 10.0);
    assert_eq!(scale_pitch_x(20), 90.0);
    assert_eq!(scale_pitch_x(10), 50.0);
    
    // Grid Y: 0 - 6 -> 10.0% - 90.0%
    assert_eq!(scale_pitch_y(0), 10.0);
    assert_eq!(scale_pitch_y(6), 90.0);
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd "to windows/fm-tools-desktop/src-tauri" && cargo test fm_core::tactic_test`  
Expected: FAIL

- [ ] **Step 3: Implement `tactic_parser.rs`**

- Read active tactics vector at `TargetTableAddress - 0x70`.
- Extract formation name, active tactic index, and 11 starting XI slot records.
- Transform raw pitch coordinates (X: 0–20, Y: 0–6) to board percentages (10%–90%).
- Read player pointers assigned to each slot, linking `assigned_player_id`.
- Implement `cmd_sync_live_tactic` and `cmd_sync_live_squad` (reading club squad roster).

- [ ] **Step 4: Register commands and verify tests pass**

Register `cmd_sync_live_tactic` and `cmd_sync_live_squad` in `lib.rs`.  
Run: `cd "to windows/fm-tools-desktop/src-tauri" && cargo test`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add "to windows/fm-tools-desktop/src-tauri/src/fm_core/tactic_parser.rs" "to windows/fm-tools-desktop/src-tauri/src/lib.rs"
git commit -m "feat(tauri): implement tactic scanner and live squad extraction"
```

---

### Task 6: Rust FM Core - Rayon Parallel Extractor & In-Memory SQLite Scout

**Files:**
- Create: `to windows/fm-tools-desktop/src-tauri/src/fm_core/player_parser.rs`
- Create: `to windows/fm-tools-desktop/src-tauri/src/fm_core/database.rs`
- Modify: `to windows/fm-tools-desktop/src-tauri/src/fm_core/mod.rs`
- Modify: `to windows/fm-tools-desktop/src-tauri/src/lib.rs`
- Test: `to windows/fm-tools-desktop/src-tauri/src/fm_core/database_test.rs`

**Interfaces:**
- Consumes: `PeopleVector` address from `GlobalTable` (Stage 4-5 filter).
- Produces: Rayon parallel extraction of 61.500+ valid players, event stream `fm://sync-progress`, and SQLite in-memory query service.
- Tauri Commands: `cmd_start_database_sync`, `cmd_query_scout_players`.

- [ ] **Step 1: Write tests for SQLite query engine**

```rust
// src-tauri/src/fm_core/database_test.rs
#[test]
fn test_sqlite_in_memory_filtering() {
    let db = InMemoryPlayerDb::new().unwrap();
    db.seed_sample_players().unwrap();
    
    let query = ScoutFilterQuery {
        min_ca: Some(150),
        min_pa: Some(170),
        position: Some("STC".to_string()),
        limit: 20,
        offset: 0,
        ..Default::default()
    };
    
    let result = db.query_players(&query).unwrap();
    assert!(result.total_filtered > 0);
    assert!(result.players[0].ca >= 150);
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd "to windows/fm-tools-desktop/src-tauri" && cargo test fm_core::database_test`  
Expected: FAIL

- [ ] **Step 3: Implement `player_parser.rs` and `database.rs`**

- `player_parser.rs`: Port VTable classification (Type 2 pure player & Type 3 player-staff) from `rust_processor/src/bin/genie_get_data.rs`. Use Rayon to extract 61.500+ players in parallel chunks.
- Stream progress via `app.emit("fm://sync-progress", payload)` across stages: `hooking`, `fingerprinting`, `vectors`, `parsing_players`, `indexing_sqlite`, `completed`.
- `database.rs`: Manage a thread-safe `Arc<Mutex<rusqlite::Connection>>` in Tauri application state (`:memory:`). Create table with indexes on `(ca, pa, rpa, age, club_id)`. Execute fast parameter-bound SQL queries with pagination and ordering.

- [ ] **Step 4: Register commands and verify tests pass**

Register `cmd_start_database_sync` and `cmd_query_scout_players` in `lib.rs`.  
Run: `cd "to windows/fm-tools-desktop/src-tauri" && cargo test`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add "to windows/fm-tools-desktop/src-tauri/src/fm_core/player_parser.rs" "to windows/fm-tools-desktop/src-tauri/src/fm_core/database.rs" "to windows/fm-tools-desktop/src-tauri/src/lib.rs"
git commit -m "feat(tauri): implement Rayon parallel player extractor and SQLite scout"
```

---

### Task 7: Rust FM Core - Safe Transactional Memory Modifier

**Files:**
- Create: `to windows/fm-tools-desktop/src-tauri/src/fm_core/modifier.rs`
- Modify: `to windows/fm-tools-desktop/src-tauri/src/fm_core/mod.rs`
- Modify: `to windows/fm-tools-desktop/src-tauri/src/lib.rs`
- Test: `to windows/fm-tools-desktop/src-tauri/src/fm_core/modifier_test.rs`

**Interfaces:**
- Consumes: Target player/club addresses, user modifier payloads (`ModifyFinancesPayload`, `ModifyPlayerPayload`).
- Produces: Atomic transactional memory writing with `VirtualProtectEx` protection restoration.
- Tauri Commands: `cmd_modify_club_finances`, `cmd_modify_player`, `cmd_heal_all_squad`.

- [ ] **Step 1: Write test for transactional memory patch boundary**

```rust
// src-tauri/src/fm_core/modifier_test.rs
#[test]
fn test_modifier_payload_validation() {
    let valid_payload = ModifyPlayerPayload {
        player_id: 19273276,
        set_condition_100: true,
        set_sharpness_100: true,
        ca_override: Some(180),
        pa_override: Some(190),
        heal_injuries: false,
        attributes_patch: None,
    };
    assert!(validate_player_payload(&valid_payload).is_ok());

    let invalid_ca = ModifyPlayerPayload {
        ca_override: Some(250), // invalid CA > 200
        ..valid_payload
    };
    assert!(validate_player_payload(&invalid_ca).is_err());
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd "to windows/fm-tools-desktop/src-tauri" && cargo test fm_core::modifier_test`  
Expected: FAIL

- [ ] **Step 3: Implement `modifier.rs`**

- Implement atomic `safe_write_process_memory`:
  1. Call `VirtualProtectEx` to set `PAGE_EXECUTE_READWRITE` on exact byte range.
  2. Call `WriteProcessMemory`.
  3. Immediately restore original memory protection flags via `VirtualProtectEx`.
- Implement `modify_finances`: Patch bank balance (`+0x14`) and transfer budget.
- Implement `modify_player`: Patch condition (`+0x1f8` = 10000), sharpness (`+0x1f4` = 10000), CA (`+0x200`), PA (`+0x202`), homegrown flags, and nationalities.
- Implement `heal_all_squad`: Batch heal condition and sharpness for all roster members.

- [ ] **Step 4: Register commands and verify tests pass**

Register `cmd_modify_club_finances`, `cmd_modify_player`, `cmd_heal_all_squad` in `lib.rs`.  
Run: `cd "to windows/fm-tools-desktop/src-tauri" && cargo test`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add "to windows/fm-tools-desktop/src-tauri/src/fm_core/modifier.rs" "to windows/fm-tools-desktop/src-tauri/src/lib.rs"
git commit -m "feat(tauri): implement safe transactional memory modifier"
```

---

### Task 8: Rust FM Core - Stats Lab Differential Engine & Staging

**Files:**
- Create: `to windows/fm-tools-desktop/src-tauri/src/fm_core/stats_lab.rs`
- Modify: `to windows/fm-tools-desktop/src-tauri/src/fm_core/mod.rs`
- Modify: `to windows/fm-tools-desktop/src-tauri/src/lib.rs`
- Test: `to windows/fm-tools-desktop/src-tauri/src/fm_core/stats_lab_test.rs`

**Interfaces:**
- Consumes: Target player ID and differential snapshot IDs.
- Produces: Per-90 formula calculation `(raw_delta * 90) / minutes_played`, structured T1/T2 differential reports.
- Tauri Commands: `cmd_capture_snapshot_t1`, `cmd_compare_snapshot_t2`, `cmd_get_player_118_columns`.

- [ ] **Step 1: Write test for per-90 formula calculation**

```rust
// src-tauri/src/fm_core/stats_lab_test.rs
#[test]
fn test_per_90_metric_calculation() {
    let raw_goals = 2;
    let minutes_played = 90;
    assert_eq!(calculate_per_90(raw_goals, minutes_played), 2.0);

    let raw_tackles = 3;
    let minutes_sub = 45;
    assert_eq!(calculate_per_90(raw_tackles, minutes_sub), 6.0);
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd "to windows/fm-tools-desktop/src-tauri" && cargo test fm_core::stats_lab_test`  
Expected: FAIL

- [ ] **Step 3: Implement `stats_lab.rs`**

- Implement `cmd_capture_snapshot_t1`: Save player raw counters snapshot in memory with unique timestamp ID.
- Implement `cmd_compare_snapshot_t2`: Compare T2 against T1, compute integer deltas and calculate per-90 metrics.
- Implement `cmd_get_player_118_columns`: Return structured mapping of validated metrics based on match history pointers.

- [ ] **Step 4: Register commands and verify tests pass**

Register `cmd_capture_snapshot_t1`, `cmd_compare_snapshot_t2`, and `cmd_get_player_118_columns` in `lib.rs`.  
Run: `cd "to windows/fm-tools-desktop/src-tauri" && cargo test`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add "to windows/fm-tools-desktop/src-tauri/src/fm_core/stats_lab.rs" "to windows/fm-tools-desktop/src-tauri/src/lib.rs"
git commit -m "feat(tauri): implement stats lab differential calculations and staging endpoints"
```

---

### Task 9: End-to-End Integration, Build Verification & Cleanup

**Files:**
- Create: `open_tauri_workbench.bat`
- Modify: `open_database_scout.bat`
- Modify: `to windows/fm-tools-desktop/package.json`
- Test: Full end-to-end frontend build and Tauri crate compilation

**Interfaces:**
- Consumes: All completed frontend and backend modules.
- Produces: Production build verification and updated launcher batch scripts.

- [ ] **Step 1: Verify frontend build producing static assets**

Run: `cd "to windows/fm-tools-desktop" && bun run build`  
Expected: Clean build into `dist/` with zero Next.js errors.

- [ ] **Step 2: Verify full Rust backend build**

Run: `cd "to windows/fm-tools-desktop/src-tauri" && cargo check`  
Expected: Zero compilation errors.

- [ ] **Step 3: Update launch scripts**

Update `open_database_scout.bat` to launch the Tauri desktop application.  
Create `open_tauri_workbench.bat` for launching the workbench directly.

- [ ] **Step 4: Deprecate and remove obsolete Electron files**

Remove `electron/` directory, `next.config.ts`, and Electron devDependencies from `package.json`.  
Verify `bun test` passes completely.

- [ ] **Step 5: Final Commit**

```bash
git add "open_tauri_workbench.bat" "open_database_scout.bat" "to windows/fm-tools-desktop/"
git commit -m "chore(desktop): finalize Tauri v2 migration cutover and remove Electron remnants"
```
