# Design Specification: Migrasi FM24 Tactical Workbench ke Tauri v2 + Vite + React Router + Rust Core

**Date:** 2026-11-12  
**Author:** Antigravity & Kanselir  
**Status:** DRAFT (Updated after Builder Check)  
**Contract Reference:** `docs/TAURI_V2_INTEGRATION_CONTRACT.md`

---

## 1. Intent & The Why

Aplikasi desktop *FM24 Tactical Workbench & Global Scout* saat ini menggunakan Electron 44, Next.js 16 (App Router), dan runtime Win32 FFI `koffi` untuk membaca memori proses `fm.exe`. Arsitektur ini memiliki kelemahan:
1. **Overhead Sumber Daya Tinggi**: Electron dan runtime Node.js memakan ratusan megabyte RAM dan file distribusi installer membengkak (>150 MB).
2. **Next.js Tidak Sesuai Arsitektur Desktop Non-Server**: Next.js dipaksa berjalan sebagai static exporter (`output: 'export'`), namun tetap membawa runtime framework yang berat, memperlambat build time dan startup window WebView2.
3. **Bottleneck Serialisasi Data Antar-Proses**: Saat memindai 61.500+ pemain dari `PeopleVector`, data harus ditulis ke temporary JSON disk file sebelum dibaca oleh UI, alih-alih diindeks langsung di in-memory database native.

**Solusi:**
Migrasi total ke **Tauri v2** dengan backend **Rust Core murni** dan frontend **Vite + React 19 + React Router**, mengeksekusi langsung pembacaan Win32 API (`OpenProcess`, `RPM`, `WPM`), paralelisasi Rayon, dan database in-memory SQLite (`rusqlite`) untuk latensi query <5 milidetik dan konsumsi RAM yang sangat minim.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
* **Frontend**: Mengganti Next.js dengan Vite + React 19 + React Router (v6/v7) dan Tailwind CSS v4. Struktur rute:
  - `/` atau `/tactics`: Tactical Workbench (Pitch board, Squad assignment, Health analyzer).
  - `/database`: Global Database & Potential Scout (61.500+ pemain dengan `@tanstack/react-virtual`).
  - `/player-matrix`: Player Lab / Capacity Matrix (dipertahankan dari rute lama agar zero feature loss).
* **Backend Tauri v2**:
  - Membangun `src-tauri` dengan Rust Core terpadu.
  - Mengimplementasikan seluruh 13 Tauri Commands sesuai tabel kontrak di `TAURI_V2_INTEGRATION_CONTRACT.md`.
  - Mengimplementasikan streaming event `fm://sync-progress` untuk progres sinkronisasi real-time.
* **Rust Memory Engine**:
  - Driver Win32 native langsung (`windows-sys` atau `winapi`/raw FFI).
  - Porting algoritma ekstraksi `PeopleVector` (61.542 pemain dalam <700ms) dari `rust_processor/src/bin/genie_get_data.rs`.
  - Invariant Guardrail: Double-check invariant (`Continents == 7 && Injuries == 28`).
  - In-memory database SQLite (`rusqlite`) untuk query instan (CA, PA, RPA, posisi, umur, status EU, klub).
  - Safe memory modifier: Patching saldo kas, transfer budget, kondisi 100%, dan atribut dengan transaksi `VirtualProtectEx`.
* **Zero UI Regression**: Menjaga 100% fungsionalitas dan tampilan *Neo-Brutalist* (`rounded-none`, border hairline 1px, monokrom + `#ff5722`).

### Non-Goals
* Tidak mendesain ulang algoritma taktik, role suitability, atau projection engine di `src/engine/` (logika matematis tetap dipakai apa adanya).
* Tidak mengubah visual style atau desain UI (tetap mempertahankan token styling saat ini).
* Tidak membuat web server eksternal atau cloud backend.

### Anti-Goals
* **DILARANG** menyisakan dependensi Node.js/Electron pada paket rilis Tauri.
* **DILARANG** melakukan disk serialization JSON raksasa untuk transfer data database scouting.
* **DILARANG** melakukan blind scanning tanpa validasi double-invariant `Continents == 7 && Injuries == 28`.

---

## 3. Constraints

1. **Target Platform**: Windows 64-bit (Windows 10/11) dengan runtime WebView2.
2. **Target Process**: `fm.exe` (Steam 24.4.2/24.4.1, Steam 24.2.0, Steam 24.3.0, Epic 24.4.1, GamePass 24.4.1).
3. **Privilege Access**: `PROCESS_VM_READ | PROCESS_QUERY_INFORMATION` untuk scanner; `PROCESS_VM_WRITE | PROCESS_VM_OPERATION` dibuka secara terisolasi saat modifier dieksekusi.
4. **Rendering Limit**: Maksimal 40 baris DOM sekaligus pada tabel scouting melalui `@tanstack/react-virtual`.

---

## 4. Approaches Considered & Selected

* **Approach 1: In-Place Tauri Migration + Vite & React Router (DIPILIH)**:
  - Folder `to windows/fm-tools-desktop` diubah menjadi workspace Tauri v2 (`src-tauri/` di dalam folder ini).
  - Bundler Next.js diganti dengan Vite.
  - Komponen React 19 diadaptasi ke React Router.
  - *Alasan*: Paling bersih, hemat ukuran binary (~15MB vs ~180MB Electron), build time <3 detik, zero server-framework overhead.
* **Approach 2: Retain Next.js with Static Export in Tauri (DITOLAK)**:
  - Next.js tetap dipakai, diarahkan `output: 'export'` ke Tauri.
  - *Alasan Ditolak*: User secara eksplisit memilih React Router; Next.js menyisakan runtime boilerplate yang tidak perlu di desktop client.
* **Approach 3: Monorepo Restructuring ke Root Workspace (DITOLAK)**:
  - Memindahkan seluruh folder desktop ke `apps/desktop` di root.
  - *Alasan Ditolak*: Memutus kompatibilitas script batch launcher dan dokumentasi path lama di `AGENTS.md`.

---

## 5. Architectural Specifications (Resolved Post-Builder Check)

### 5.1 Struktur Direktori Target (`to windows/fm-tools-desktop/`)
```
to windows/fm-tools-desktop/
├── src/                          # Frontend React 19 + Vite
│   ├── main.tsx                  # Entry point React Router
│   ├── App.tsx                   # Layout & Route Switcher (Tactics, Database, Player Lab)
│   ├── pages/
│   │   ├── TacticsPage.tsx       # Dipindahkan dari src/app/page.tsx
│   │   ├── DatabasePage.tsx      # Dipindahkan dari src/app/database/page.tsx
│   │   └── PlayerLabPage.tsx     # Dipertahankan dari halaman Player Matrix
│   ├── bridge/
│   │   ├── tauriClient.ts        # Type-safe wrapper invoke & listen Tauri v2
│   │   └── types.ts              # Interface contract sinkron dengan specta
│   ├── components/               # Komponen UI eksisting (PitchBoard, Modals, dll.)
│   ├── engine/                   # Engine taktik & kalkulator (formations, roles, validator)
│   └── index.css                 # Tailwind CSS v4 styling
├── src-tauri/                    # Backend Rust Tauri v2
│   ├── Cargo.toml                # Dependencies: tauri, rayon, rusqlite, serde, specta
│   ├── tauri.conf.json           # Konfigurasi Tauri v2 window & build
│   ├── capabilities/             # Tauri v2 security capabilities
│   │   └── default.json
│   └── src/
│       ├── main.rs               # Tauri entrypoint & plugin registration
│       ├── lib.rs                # Tauri command handlers & setup
│       └── fm_core/              # Modul Memory & Database FM24
│           ├── mod.rs
│           ├── driver.rs         # Win32 RPM/WPM, Process Handle
│           ├── scanner.rs        # Global Table RVA, Invariant check, Builds, Human Manager detect
│           ├── calendar.rs       # In-game date binary parsing & season logic
│           ├── player_parser.rs  # PeopleVector & Person Struct extraction (Rayon)
│           ├── tactic_parser.rs  # 3 Active Tactics & Starting XI slot mapping
│           ├── database.rs       # In-memory SQLite store & query engine
│           └── modifier.rs       # Transactional memory patching (Finances, Players)
├── index.html                    # HTML entry point Vite
├── vite.config.ts                # Vite config (React plugin, Tauri port 1420)
└── package.json                  # Dependensi: react, react-dom, react-router-dom, lucide-react, @tanstack/react-virtual
```

### 5.2 Skema Data Lengkap (Zero UI Feature Loss)
Untuk mencegah regresi UI pada Tactical Board (`PitchBoard`), `SquadListPanel`, dan `DatabasePage`, `PlayerRecord` Rust diekspansi mencakup seluruh data yang sudah diekstrak oleh `genie_get_data.rs`:
```rust
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct PositionFamiliarity {
    pub position: String, // e.g. "GK", "DR", "DC", "DL", "DM", "MC", "MR", "ML", "AMC", "AML", "AMR", "STC"
    pub rating: u8,       // 1 - 20 (20 = Natural, 15+ = Accomplished, etc.)
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct PlayerRecord {
    pub id: u32,
    pub person_address: u64,
    pub full_name: String,
    pub club_id: u32,
    pub club_name: String,
    pub age: u8,
    pub ca: u8,
    pub pa: u8,
    pub rpa: f32,
    pub nationality: String,
    pub is_eu_national: bool,
    pub condition: u8,
    pub sharpness: u8,
    pub wage_per_week: u32,
    pub contract_expires_year: u16,
    pub positions: Vec<PositionFamiliarity>,
    pub left_foot: u8,
    pub right_foot: u8,
    pub personality: String,
    pub attributes: HashMap<String, u8>,
}
```

### 5.3 Auto-Detection Klub & Manajer Aktif di `ProcessStatus`
`ProcessStatus` diperkaya dengan metadata manajer aktif sehingga `cmd_sync_live_squad` dapat langsung mengambil skuad klub pengguna tanpa perlu input manual:
```rust
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ProcessStatus {
    pub is_connected: bool,
    pub pid: Option<u32>,
    pub module_base: Option<u64>,
    pub build_version: Option<String>,
    pub invariants_valid: bool,
    pub active_manager_name: Option<String>,
    pub active_club_id: Option<u32>,
    pub active_club_name: Option<String>,
}
```

### 5.4 SQLite In-Memory Query Engine & Schema
Memetakan langsung query options dari `DatabaseQueryOptions` frontend ke SQL:
```sql
CREATE TABLE players (
    id INTEGER PRIMARY KEY,
    person_address INTEGER,
    full_name TEXT,
    club_id INTEGER,
    club_name TEXT,
    age INTEGER,
    ca INTEGER,
    pa INTEGER,
    rpa REAL,
    nationality TEXT,
    is_eu_national INTEGER,
    condition INTEGER,
    sharpness INTEGER,
    wage_per_week INTEGER,
    contract_expires_year INTEGER,
    left_foot INTEGER,
    right_foot INTEGER,
    positions_json TEXT,
    attributes_json TEXT
);
CREATE INDEX idx_players_search ON players (ca, pa, rpa, age, club_id);
```

### 5.5 Cakupan Safe Modifier & Staging Stats Lab
* **Safe Modifier (Commands 8, 9, 10)**: Difokuskan secara ketat pada offset yang 100% terverifikasi aman:
  - Keuangan Klub: Patching `transfer_budget` dan `bank_balance` via pointer keuangan club.
  - Pemain: Kondisi fisik 100% (`+0x1f8`), ketajaman 100% (`+0x1f4`), CA override (`+0x200`), PA override (`+0x202`), status Homegrown (`HGC`/`HGN`), dan kewarganegaraan ganda.
  - Untuk `heal_all_squad`: Memulihkan kondisi & sharpness 100% seluruh skuad, sementara injury struct disiapkan safe hook-nya.
* **Stats Lab 118 Kolom (Commands 11, 12, 13)**:
  - Berdasarkan `RESEARCH_PERFORMANCE_STATS_LOG.md`, riset generalisasi metrik pertandingan 118 kolom masih aktif (Skenario B Tahap 6).
  - Tiga command ini diimplementasikan dengan schema lengkap sesuai kontrak, dan mengembalikan data snapshot berbasis match log yang saat ini tervalidasi atau fallback terstruktur, sehingga tidak memblokir fungsionalitas inti Tactics dan Global Database Scout.
