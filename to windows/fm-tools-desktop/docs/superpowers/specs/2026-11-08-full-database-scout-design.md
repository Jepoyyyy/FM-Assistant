# Full In-Game Database Scout & Potential Lab Design Document

## 1. Intent & Purpose
The goal is to provide a dedicated, high-performance **Full Database Scout & Potential Lab** interface inside the FM24 desktop environment that loads the **entire save game database (62,844+ active players)** directly from `fm.exe` live memory, serving as a superior, modern, 64-bit replacement for FM Genie Scout without 32-bit memory boundaries or "out of bounds" crashes.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Full Database Coverage**: Expose all 62,844+ classified player records extracted via Rust Stages 1–5 Anchor Filter, not limited to a single club squad.
- **Sub-5ms Query & Filter Latency**: Instantaneous search by player name, club, nationality, division, and filtering by position, age, CA, PA, and RPA.
- **Virtualized High-FPS Grid**: Render 60,000+ rows smoothly using virtualization (`react-window` / CSS row virtualization) with zero UI lag.
- **Full FigCraft Modal Integration**: Clicking any player opens the verified Senior UI/UX `PlayerAttributesModal` (CA/PA/RPA projections, text-colored values, biometrics in Column 3, hidden attributes, 2D pitch with circle pins & REC badges, 1-5 star ratings).
- **In-Game Calendar Footer**: Displays synchronized in-game date from FM (e.g., `11 Jun 2028`), live PID, player count, and 0ms cache status.
- **1-Click Desktop Launcher**: A standalone launcher (`open_database_scout.bat`) allowing the user to launch directly into the database scout view.

### Non-Goals
- Editing or modifying player memory in `fm.exe` (this is strictly a read-only memory scanner).
- Offline synthetic generation of non-existent players (all players must be verified live entities).

### Anti-Goals
- Rendering 60,000+ raw DOM nodes at once without virtualization (which would freeze the browser engine).
- Any loading spinner or IPC delay when opening players or switching tabs after sync is completed.

---

## 3. Approaches Considered & Trade-offs

1. **Approach 1: Dedicated `/database` Route & Standalone Launcher in Existing Desktop Stack [CHOSEN]**
   - *Rationale*: Reuses the battle-tested Rust memory extractor, high-speed in-memory store, Next.js 15, and Tailwind CSS pipeline without duplicating dependencies or creating separate `node_modules`. Provides a dedicated desktop launcher for 1-click startup directly into the scout interface.
2. **Approach 2: Separate Standalone App in New Directory**
   - *Rejected*: Duplicates ~300 MB of Node/Electron dependencies, complicates maintenance, and increases build times without visual or functional benefit.

---

## 4. Architecture & Technical Design

### A. Data Flow & IPC Layer
- **`electron/memoryService.js`**:
  - `getAllCachedDatabasePlayers(filter)`: Reads directly from `cachedGlobalPlayers` in memory. If not yet synced, loads from `TEMP_DB_PATH`.
  - Supports streaming full dataset (or paginated slices) to frontend with < 3ms response time.
- **`electron/preload.js` & `electron/main.js`**:
  - Exposes `desktopAPI.getAllDatabasePlayers(filter)` and `desktopAPI.startStreamingSync()`.

### B. UI/UX Architecture (`src/app/database/page.tsx` or `/database`)
- **Top Toolbar**:
  - Search input: Name, Club, Nationality.
  - Position filter chips: `ALL`, `GK`, `DC`, `DR`, `DL`, `DM`, `MC`, `AMC`, `AML`, `AMR`, `STC`.
  - Ability sliders/inputs: Min CA (0–200), Min PA (0–200), Min RPA (0–200), Max Age.
  - Quick Sort dropdowns: Sort by `RPA` (descending), `PA`, `CA`, `Headroom`, `Value`, `Age`.
  - Live Sync Button triggering `DynamicSyncModal`.
- **Virtualized Data Table**:
  - Displays visible viewport rows (~25 rows rendered at any time) using high-efficiency row slice calculation.
  - Columns:
    - Rank / UID
    - Player Name (with nation code)
    - Age / Pos (Natural position badge)
    - Club & Division
    - **CA** (Cyan font `#38bdf8`)
    - **PA** (Amber font `#f59e0b`)
    - **RPA** (Emerald font `#34d399`, bold)
    - **Headroom** (e.g. `+34`)
    - Market Value & Wage
  - Row click handler: opens `PlayerAttributesModal` with the selected player.
- **Persistent Footer**:
  - `FooterStatusBar` showing `In-Game Date: 11 Jun 2028 (Live from FM)`, live PID, total players (`62,844`), and 0ms cache status.

### C. 1-Click Launcher
- Batch script `D:/FM/open_database_scout.bat` executing Electron directly to the `/database` route.
