# FM24 Live Workbench: Tauri v2 + Rust Integration Contract
**Version:** 1.0.0-PROPOSAL  
**Author:** Antigravity & Kanselir  
**Status:** Approved for Architecture Review  

---

## 1. Arsitektur Komunikasi Tingkat Sistem

Arsitektur aplikasi menggunakan model **Unified Rust Core + Web Frontend (Vite + React 19)** yang diorkestrasi oleh **Tauri v2**. Tidak ada lagi Node.js runtime, Electron, subprocess spawning yang rapuh, atau script `.bat` eksternal.

```
+--------------------------------------------------------------------------------+
| FRONTEND LAYER: Vite + React 19 + TypeScript + Tailwind                        |
| - Virtualized Tables (@tanstack/react-virtual)                                 |
| - 2D Pitch Canvas & Tactical Board                                             |
| - In-Game Modifier Modal & Performance Lab                                     |
+--------------------------------------------------------------------------------+
                       ▲                                      │
   Tauri Events (Push) │                                      │ Tauri Commands (Invoke)
   e.g. "fm://sync-progress"                                  │ e.g. "cmd_sync_squad"
                       │                                      ▼
+--------------------------------------------------------------------------------+
| TAURI v2 IPC BRIDGE (Type-Safe RPC via specta)                                  |
+--------------------------------------------------------------------------------+
                       ▲                                      │
        Data Streams   │                                      ▼ Native Execution
+--------------------------------------------------------------------------------+
| RUST BACKEND CORE (crates/fm-core)                                              |
| - Win32 Memory Driver (OpenProcess, RPM, WPM)                                   |
| - Tahap 1-5 Anchor Filter (VTable Classifier, Invariants Check)                 |
| - Rayon Parallel Scanners (206k entities in < 180ms)                            |
| - SQLite In-Memory Database (Instant SQL queries for scouting)                  |
| - Safe Memory Modifier (Transaction-safe bytes patching)                       |
+--------------------------------------------------------------------------------+
                                       ▲
                                       │ Direct ReadProcessMemory / WriteProcessMemory
                                       ▼
                     [ Target: fm.exe (PID 64-bit) ]
```

---

## 2. Standar Protokol Komunikasi

### 2.1 Pola Permintaan/Respons (Tauri Commands)
Setiap fungsi backend diekspos melalui anotasi `#[tauri::command]`. Semua fungsi mengembalikan `Result<T, FmError>` yang di frontend otomatis menjadi `Promise<T>` atau melempar rejected error bertipe seragam.

```rust
// Rust Standard Return Pattern
pub type CommandResult<T> = Result<T, FmError>;
```

### 2.2 Pola Event Streaming (Tauri Event API)
Untuk operasi yang memakan waktu (misal: ekstraksi database 206.000 pemain), backend tidak memblokir UI melainkan mengirim stream event progres:
* Event Name: `fm://sync-progress`
* Channel: `app.emit("fm://sync-progress", ProgressPayload)`

---

## 3. Skema Tipe Data (Rust Structs & TypeScript Interfaces)

Semua tipe data disinkronkan secara otomatis menggunakan generator `tauri-specta` untuk memastikan zero-drift antara Rust dan TypeScript.

### 3.1 Status Koneksi Game & Kalender
```rust
// Rust
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ProcessStatus {
    pub is_connected: bool,
    pub pid: Option<u32>,
    pub module_base: Option<u64>,
    pub build_version: Option<String>, // e.g. "24.4.2 (1962325)"
    pub invariants_valid: bool,        // Continents == 7 && Injuries == 28
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct GameDateInfo {
    pub day_of_year: u16,              // 1 - 366
    pub year: u16,                     // e.g. 2027
    pub display_date: String,          // e.g. "Rabu, 4 Agustus 2027"
    pub iso_date: String,              // "2027-08-04"
    pub active_season: String,         // "2027/2028"
    pub is_pre_season: bool,
}
```

```typescript
// TypeScript
export interface ProcessStatus {
  is_connected: boolean;
  pid: number | null;
  module_base: number | null;
  build_version: string | null;
  invariants_valid: boolean;
}

export interface GameDateInfo {
  day_of_year: number;
  year: number;
  display_date: string;
  iso_date: string;
  active_season: string;
  is_pre_season: boolean;
}
```

---

### 3.2 Skuad & Taktik Aktif (Tactical Workbench)
```rust
// Rust
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct LiveTacticSlot {
    pub slot_index: u8,                // 0 - 10 (Starting XI)
    pub position_code: String,         // e.g. "GK", "DCR", "MCL", "STC"
    pub pitch_x: f32,                  // Scaled 10.0 - 90.0%
    pub pitch_y: f32,                  // Scaled 10.0 - 90.0%
    pub assigned_player_id: Option<u32>,
    pub role_id: u16,
    pub duty_id: u8,
    pub mentality: String,             // "Defensive", "Balanced", "Attacking", etc.
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct LiveTacticResponse {
    pub club_id: u32,
    pub club_name: String,
    pub formation_name: String,        // e.g. "4-3-3 DM Wide", "Asym 3-2-4-1"
    pub slots: Vec<LiveTacticSlot>,
}
```

```typescript
// TypeScript
export interface LiveTacticSlot {
  slot_index: number;
  position_code: string;
  pitch_x: number;
  pitch_y: number;
  assigned_player_id: number | null;
  role_id: number;
  duty_id: number;
  mentality: string;
}

export interface LiveTacticResponse {
  club_id: number;
  club_name: string;
  formation_name: string;
  slots: LiveTacticSlot[];
}
```

---

### 3.3 Pemain & Database Global (Scouting)
```rust
// Rust
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct PlayerAttributeSet {
    pub pace: u8, pub acceleration: u8, pub stamina: u8, pub strength: u8,
    pub passing: u8, pub vision: u8, pub decisions: u8, pub composure: u8,
    pub finishing: u8, pub tackling: u8, pub positioning: u8, pub anticipation: u8,
    // ... all 36 Genie core attributes
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct PlayerRecord {
    pub id: u32,
    pub person_address: u64,
    pub full_name: String,
    pub club_id: u32,
    pub club_name: String,
    pub age: u8,
    pub ca: u8,                        // Current Ability (1-200)
    pub pa: u8,                        // Potential Ability (1-200)
    pub nationality: String,
    pub is_eu_national: bool,
    pub condition: u8,                 // 0 - 100%
    pub sharpness: u8,                 // 0 - 100%
    pub wage_per_week: u32,
    pub contract_expires_year: u16,
    pub attributes: PlayerAttributeSet,
}
```

---

### 3.4 In-Game Live Modifier (Safe Writes)
```rust
// Rust
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ModifyFinancesPayload {
    pub club_id: u32,
    pub new_transfer_budget: Option<i64>,
    pub new_wage_budget_weekly: Option<i64>,
    pub new_bank_balance: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ModifyPlayerPayload {
    pub player_id: u32,
    pub set_condition_100: bool,
    pub set_sharpness_100: bool,
    pub heal_injuries: bool,
    pub ca_override: Option<u8>,
    pub pa_override: Option<u8>,
    pub attributes_patch: Option<std::collections::HashMap<String, u8>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ModifierResult {
    pub success: bool,
    pub patched_offsets_count: u32,
    pub message: String,
}
```

---

### 3.5 Performance Stats & Match Lab (118 Kolom & T1 vs T2 Diff)
```rust
// Rust
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct MatchSnapshotT1 {
    pub snapshot_id: String,
    pub timestamp_ms: u64,
    pub target_player_id: u32,
    pub person_base_address: u64,
    pub raw_counters_t1: std::collections::HashMap<String, i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct MatchDifferentialReport {
    pub player_id: u32,
    pub player_name: String,
    pub minutes_played_delta: u16,
    pub delta_counters: std::collections::HashMap<String, i32>, // e.g. "goals": 2, "tackles_won": 5
    pub metrics_per_90: std::collections::HashMap<String, f32>, // Computed: (raw * 90) / minutes
}
```

---

## 4. Daftar Lengkap Kontrak Tauri Commands (RPC Endpoints)

| Domain | Command Name (Frontend Invoke) | Parameter Input | Output Return |
| :--- | :--- | :--- | :--- |
| **System** | `cmd_check_fm_status` | *(none)* | `CommandResult<ProcessStatus>` |
| **System** | `cmd_attach_fm_process` | `{ pid?: number }` | `CommandResult<ProcessStatus>` |
| **System** | `cmd_get_in_game_date` | *(none)* | `CommandResult<GameDateInfo>` |
| **Tactics** | `cmd_sync_live_tactic` | *(none)* | `CommandResult<LiveTacticResponse>` |
| **Tactics** | `cmd_sync_live_squad` | `{ club_id?: number }` | `CommandResult<Vec<PlayerRecord>>` |
| **Scout** | `cmd_start_database_sync` | `{ force_reload: boolean }` | `CommandResult<bool>` (streams progress) |
| **Scout** | `cmd_query_scout_players` | `{ query: ScoutFilterQuery }` | `CommandResult<ScoutQueryResult>` |
| **Modifier** | `cmd_modify_club_finances` | `{ payload: ModifyFinancesPayload }`| `CommandResult<ModifierResult>` |
| **Modifier** | `cmd_modify_player` | `{ payload: ModifyPlayerPayload }` | `CommandResult<ModifierResult>` |
| **Modifier** | `cmd_heal_all_squad` | `{ club_id: number }` | `CommandResult<ModifierResult>` |
| **Stats Lab** | `cmd_capture_snapshot_t1` | `{ player_id: number }` | `CommandResult<MatchSnapshotT1>` |
| **Stats Lab** | `cmd_compare_snapshot_t2` | `{ snapshot_id: string }` | `CommandResult<MatchDifferentialReport>` |
| **Stats Lab** | `cmd_get_player_118_columns`| `{ player_id: number }` | `CommandResult<HashMap<String, f32>>` |

---

## 5. Streaming Events Contract

Frontend mendengarkan event via `listen` API dari Tauri:

```typescript
import { listen } from '@tauri-apps/api/event';

// 1. Ingestion Progress Event
interface SyncProgressEvent {
  stage: 'hooking' | 'fingerprinting' | 'vectors' | 'parsing_players' | 'indexing_sqlite' | 'completed';
  percent: number;       // 0 to 100
  entities_processed: number;
  total_entities: number;
  elapsed_ms: number;
}

const unlisten = await listen<SyncProgressEvent>('fm://sync-progress', (event) => {
  console.log(`Syncing: ${event.payload.percent}% - Stage: ${event.payload.stage}`);
});
```

---

## 6. Standar Keamanan Memori (Zero-Crash Guardrails)

1. **Double-Invariant Check Mandatori**:
   Sebelum memindai struktur pemain atau menjalankan write modifier, backend Rust WAJIB mengecek:
   `Continents == 7` && `Injuries == 28`. Jika invariant meleset (misal game ganti versi / crash), eksekusi dibatalkan dengan return `Err(FmError::InvalidBuildInvariant)`.
2. **Safe Write Transaction**:
   Ketika memodifikasi RAM game, `VirtualProtectEx` hanya dibuka pada range byte yang dituju, ditulis menggunakan `WriteProcessMemory`, lalu dikembalikan ke proteksi asalnya dalam satu blok transaksi tertutup.
3. **Virtual Windowing Mandatori**:
   Frontend TIDAK BOLEH merender lebih dari 40 baris DOM sekaligus. Komponen tabel scouting wajib dibungkus oleh `@tanstack/react-virtual`.
