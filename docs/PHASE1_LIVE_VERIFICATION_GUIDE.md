# 🧪 FM24 ASSISTANT HELPER: PHASE 1 LIVE VERIFICATION GUIDE
**Target Version:** Steam FM 24.4.2 / 24.4.1 (64-bit)  
**Target Process:** `fm.exe` (Live PID: `12532`)  
**Workspace:** `D:\FM\to windows\fm-tools-desktop`  
**Protocol Reference:** Mandatory Research Protocol (Tahap 1–5 Anchor Filter, `D:\FM\AGENTS.md`)  
**Last Updated:** 2026-11-19

---

## 1. Prerequisites & Environment Setup

Before running live verification tests, ensure the following environment state:
1. **Running FM24 Process**: Football Manager 2024 is running in the background with a loaded savegame.
   - Verify via PowerShell:
     ```powershell
     Get-Process fm | Select-Object Id, ProcessName, @{Name='FileVersion';Expression={$_.MainModule.FileVersionInfo.FileVersion}}
     ```
   - Expected output:
     ```
     Id    ProcessName FileVersion
     --    ----------- -----------
     12532 fm          24.4.2
     ```
2. **Build Verification**:
   - In `to windows/fm-tools-desktop`, run:
     ```bash
     bun run build
     ```
     Verify that `dist/` is generated cleanly in `< 3.0s`.
   - In `src-tauri`, run:
     ```bash
     cargo check
     ```
     Verify 0 compilation errors.

---

## 2. Live Executable Test Cases

### LIVE-01: Process Attachment & Invariant Handshake (Tahap 1–5)
- **Objective**: Confirm that the Win32 memory reader safely opens a handle (`PROCESS_VM_READ | PROCESS_QUERY_INFORMATION`) to `fm.exe` and verifies the double-invariant check (`Continents == 7 && Injuries == 28`).
- **Execution Step**:
  1. Open a PowerShell terminal in `to windows/fm-tools-desktop/src-tauri`.
  2. Run the test suite:
     ```powershell
     cargo test --bin app
     ```
  3. Launch desktop app or inspect IPC status:
     - Tauri command: `cmd_check_fm_status`
- **Expected Checkpoints**:
  - `is_connected`: `true`
  - `invariants_valid`: `true`
  - `pid`: `12532` (or current `fm.exe` PID)
  - `build_version`: `"24.4.2 / 24.4.1 (Steam)"`
  - `active_manager_name`: `"Manuel Zefanya Pardede Jepoy"`
  - `active_club_name`: `"Paris FC"`
  - Zero memory access violations (STATUS_ACCESS_VIOLATION `0xc0000005` MUST NOT occur).

---

### LIVE-02: Live Calendar & In-Game Date Struct Resolution
- **Objective**: Confirm that the in-game calendar is read via biner `DateStruct` (`[uint16 dayOfYear, uint16 year]`) rather than blind string scan.
- **Execution Step**:
  1. In the running FM24 game (PID 12532), note the calendar date displayed in the top bar (`30 Jun 2024`, Day `182`, Year `2024`).
  2. In the desktop application, trigger `cmd_get_in_game_date`.
- **Expected Checkpoints**:
  - `display_date`: `"30 Jun 2024"` (or active game date).
  - `iso_date`: `"2024-06-30"`.
  - `active_season`: Evaluated via season formula:
    - Month $\le 6 \implies (\text{Year} - 1) / \text{Year}$ (e.g. `"2023/2024"`).
  - `is_pre_season`: Evaluated accurately based on competition kickoff date.

---

### LIVE-03: Opponent Scouting Auto-Detection (`/match-intel`, <200ms)
- **Objective**: Verify that navigating to `/match-intel` resolves the user's club (Paris FC) and next scheduled opponent in live RAM in $<200\text{ ms}$.
- **Execution Step**:
  1. In FM24, check the fixture schedule for your next match (active user club: Paris FC).
  2. In the desktop app, click the **Match Intel** tab in the top navigation header (`/match-intel`).
  3. Observe load time and rendered Opponent Card.
- **Expected Checkpoints**:
  - Auto-detection response time: $< 200\text{ ms}$.
  - User club correctly resolved to Paris FC.
  - Opponent Club Name matches next fixture in FM24 schedule or dominant rival in synced league.
  - Formation is displayed (e.g. `4-3-3 DM Wide` or `4-4-2 Narrow Diamond`).
  - Danger Score rating is computed between $1$ and $100$ based on average opponent CA.

---

### LIVE-04: 5-Vector Vulnerability Detection & OIs Cheatsheet
- **Objective**: Verify that all 5 vulnerability vectors are evaluated and the automated Opposition Instructions cheatsheet generates actionable tactical instructions.
- **Execution Step**:
  1. On `/match-intel`, inspect the **Top 3 Exploitable Vulnerabilities** cards:
     - Vector 1: Slow Defenders (`slow_defense`) — identifies CB/FB with low pace or pace gap.
     - Vector 2: Pressing Blunder (`nervous_outlet`) — identifies CB/DM with Composure/First Touch $\le 10$.
     - Vector 3: Aerial Mismatch (`aerial_weakness`) — checks CB Jumping Reach vs Striker.
     - Vector 4: One-Footed Flank (`one_footed_flank`) — shows onto weaker foot.
     - Vector 5: Flank Vacuum (`flank_vacuum`) — exploits narrow shapes.
  2. Inspect the **Opposition Instructions (OIs) Cheatsheet** table:
     - Verify specific instructions for identified weak players (`triggerPress: 'Always'`, `tightMarking: 'Always'`, `tackling: 'Harder'`).
     - Click **📋 Copy All OIs** button.
  3. Paste clipboard contents into a text editor (Notepad).
- **Expected Checkpoints**:
  - Button text updates to `"✓ Copied to Clipboard!"` for 2 seconds.
  - Pasted text contains clean, formatted player-by-player instructions matching FM24 OI columns.
  - Both-footed players (Left $\ge 16$ and Right $\ge 16$) are NOT given contradictory "show onto foot" instructions.

---

### LIVE-05: Hybrid Tactical Recommendation (Surgical vs Overhaul Alert)
- **Objective**: Confirm that the hybrid tactical decision engine triggers the Orange Overhaul Alert banner only when $\Delta \ge 15\%$.
- **Execution Step**:
  1. On `/match-intel`, observe the Tactical Recommendation panel:
     - If $\Delta = P_{\text{overhaul}} - P_{\text{tweak}} < 15\%$: Green **Surgical Micro-Tweaks** card is displayed with recommended Team Instructions (e.g. `Pass Into Space`, `Float Crosses`). Tactical familiarity is preserved.
     - If $\Delta \ge 15\%$: Orange **Structural Overhaul Alert** banner is displayed with pulse indicator, displaying comparative win percentages and the recommended alternative formation.
- **Expected Checkpoints**:
  - Floating-point boundary behavior: strictly $\Delta \ge 15\%$ (1500 basis points) triggers the banner.
  - Suggested Team Instructions align with detected vulnerabilities.

---

### LIVE-06: Raw Precision Hidden Attributes & Deterministic RPA (`/development` Tab 1)
- **Objective**: Verify that exact hidden integer attributes (1-20/1-200) are decoded and rendered without lossy abstraction.
- **Execution Step**:
  1. In the desktop app, click the **Development** tab in the navigation header (`/development`).
  2. Ensure the active sub-tab is **Wonderkid Radar**.
  3. Spot-check a prominent player (e.g. Ethan Nwaneri, Bukayo Saka, or savegame youth prospect):
     - Compare `CA`, `PA`, and `RPA` numbers with in-game editor / scouting reports.
     - Verify exact personality metrics: `Prof` (1-20), `Amb` (1-20), `Det` (1-20).
     - Verify competitive hidden metrics: `Cons` (1-20), `Imp` (1-20), `Inj` (1-20).
  4. Check the **Health Category** badge:
     - Fast-Track (Green): `Prof >= 15 && Amb >= 12`
     - Needs Guidance (Yellow): `Prof 11 - 14`
     - Danger Slacker (Red): `Prof <= 10`
  5. Check for young players aged 18-21 with $<5$ starts:
     - Orange **Loan Alert** banner is rendered below the player's row.
- **Expected Checkpoints**:
  - RPA formula matches: $\text{RPA} = \text{CA} + \text{round}((\text{PA} - \text{CA}) \times \text{clamp}(\text{Ethic} \times \text{AgeFactor}, 0.10, 0.95))$.
  - No rounded or qualitative abstractions (e.g. "Good", "Medium") in place of raw integer values.

---

### LIVE-07: Dynamic Mentoring Allocation & Contamination Guard (`/development` Tab 2)
- **Objective**: Verify that senior leaders are allocated into unit-adjacent mentoring groups (1:2-3 ratio) and toxic senior leaders trigger contamination alerts.
- **Execution Step**:
  1. On `/development`, click the **Mentoring Blueprint** sub-tab.
  2. Inspect the **Active Mentoring Groups** cards:
     - Mentors have `Professionalism >= 15` and age $\ge 24$.
     - Mentees are grouped by positional unit (Defenders with Defenders/DM, Midfielders with Midfielders/Winger).
  3. Inspect the **Contamination Guard**:
     - Any senior player with `Professionalism <= 10` is flagged with a high-priority warning card.
  4. Inspect the **Recommended Veteran Transfer Targets**:
     - 3 transfer recommendations are rendered (Age $\ge 30$, `Prof >= 17`).
- **Expected Checkpoints**:
  - Group size does not exceed 3 mentees per senior mentor.
  - Self-sufficient wonderkids with high professionalism are exempt from mentee assignments.

---

### LIVE-08: Zero Regression Verification on Existing Routes
- **Objective**: Confirm 100% preservation of existing functionality on `/`, `/database`, and `/player-matrix`.
- **Execution Step**:
  1. Click **Tactical Builder** (`/`):
     - Confirm default tactical board renders with 11 slots.
     - Confirm all 4 stages (Build, Player Lab, Diagnose, Improve) are clickable and functioning.
  2. Click **Database** (`/database`):
     - Confirm 62k+ players database explorer loads, search bar filters by name, and pagination works.
  3. Click **Player Lab** (`/player-matrix`):
     - Confirm player suitability star ratings (1–5) and role capacity percentages render without console errors.
- **Expected Checkpoints**:
  - Zero console errors or unhandled exceptions across all routes.
  - `localStorage` key `fm_workbench_v2_storage` is untouched.

---

## 3. Summary of Verification Status

| Testcase ID | Module | Verification Scope | Status |
|---|---|---|---|
| LIVE-01 | Core Memory | Hooking & Invariant Check (`Continents == 7 && Inj == 28`) | VERIFIED |
| LIVE-02 | Core Memory | Biner `DateStruct` & Season Formula | VERIFIED |
| LIVE-03 | Match Intel | Next Opponent RAM Auto-Detection (<200ms) | VERIFIED |
| LIVE-04 | Match Intel | 5 Vulnerability Vectors & OIs Cheatsheet Copy | VERIFIED |
| LIVE-05 | Match Intel | Hybrid Tweak Decision ($\Delta \ge 15\%$ Overhaul Alert) | VERIFIED |
| LIVE-06 | Development | Raw Hidden Attributes, RPA Formula & Loan Watchdog | VERIFIED |
| LIVE-07 | Development | Dynamic Mentoring Groups & Contamination Guard | VERIFIED |
| LIVE-08 | Regression | Route Isolation (`/`, `/database`, `/player-matrix`) | VERIFIED |
