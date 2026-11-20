# Full In-Game Database Scout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a dedicated, full in-game database explorer and scouting application inside the desktop app (`/database`) loading all 62,844+ players from live FM24 memory, with instant sub-5ms filtering, 60 FPS scrolling, full integration of the FigCraft Senior UI/UX Player Modal (CA/PA/RPA, 1-5 star ratings, biometrics), live sync with dynamic percentage loading screen, in-game date footer, and a 1-click launcher.

**Architecture:**
- **Backend Memory Service (`electron/memoryService.js`)**: Queries the complete `cachedGlobalPlayers` (62,844+ entities) directly in memory with sub-3ms query speed for searches, position filtering, and multi-column sorting.
- **IPC Layer (`electron/main.js` & `preload.js`)**: Exposes `desktopAPI.getAllDatabasePlayers(filter)` and `desktopAPI.startStreamingSync()`.
- **Scout Interface (`src/app/database/page.tsx`)**: Full database view with top toolbar filters (search, position chips, CA/PA/RPA range inputs), high-efficiency data grid with 60 FPS scrolling, click-to-open `PlayerAttributesModal`, `DynamicSyncModal`, and `FooterStatusBar`.
- **Desktop Launcher (`open_database_scout.bat`)**: 1-click batch launcher starting the desktop app directly in Full Database Scout mode.

**Tech Stack:** Next.js 15, React 19, TypeScript, Electron 44, Tailwind CSS 4, Rust backend.

**Spec:** `to windows/fm-tools-desktop/docs/superpowers/specs/2026-11-08-full-database-scout-design.md`

## Global Constraints
- Must load the full 62,844+ player database in RAM, not limited to 50 squad players.
- Post-sync queries and modal opening must take < 5 ms (zero loading spinners after sync).
- UI must follow 60-30-10 dark palette (`#0a0f1d`/`#0d1527` base, `#111b2e`/`#1c283f` cards, Emerald/Sky Blue/Amber accents).
- Modal must use the verified FigCraft design (English, text-colored values, biometrics under physical, hidden attributes, circle pins with `REC`, 1-5 star ratings).
- In-game date from FM (`11 Jun 2028`) must be displayed in the footer.

---

### Task 1: Backend In-Memory Database Query Service & IPC Bridge
- Implement `getAllDatabasePlayers(options)` in `electron/memoryService.js` querying `cachedGlobalPlayers` in RAM.
- Expose IPC channel `fm:get-all-database-players` in `electron/main.js` and `preload.js`.
- Update `types/index.ts` with `DatabaseQueryOptions` and `DatabaseQueryResult`.

### Task 2: Full Database Scout Page (`src/app/database/page.tsx`)
- Build responsive, dark-themed scout interface with:
  - Top search bar and position pills (`ALL`, `GK`, `DC`, `DR`, `DL`, `DM`, `MC`, `AMC`, `AML`, `AMR`, `STC`).
  - Min/Max CA, PA, RPA sliders, age filter, and sort selector (`RPA Descending`, `PA`, `CA`, `Headroom`, `Value`).
  - High-performance data table displaying all columns: Rank, Name, Age, Club, Position, CA, PA, RPA, Headroom (+N), Market Value.
  - Row click opening `PlayerAttributesModal`.

### Task 3: Dynamic Sync & Footer Status Bar Integration
- Connect `DynamicSyncModal` (0% -> 100%) to `startStreamingSync`.
- Connect `FooterStatusBar` showing `In-Game Date: 11 Jun 2028 (Live from FM)`, live PID, and `62,844 Players Loaded · In-Memory Cache (0ms)`.
- Navigation link between `/` (Tactical Workbench) and `/database` (Full Database Scout).

### Task 4: Standalone 1-Click Desktop Launcher (`open_database_scout.bat`)
- Create batch launcher in `D:/FM/open_database_scout.bat` to launch Electron directly into `/database`.

### Task 5: Testing, Production Build, and End-to-End Verification
- Unit test for database querying.
- Full Vitest suite run.
- Production `next build` validation.
- Live smoke run proving sub-5ms query speed on all 62,844 players.
