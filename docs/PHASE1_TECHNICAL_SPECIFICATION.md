# 📘 FM24 ASSISTANT HELPER: PHASE 1 PILOT TECHNICAL SPECIFICATION
**Version:** 1.0.0-PILOT  
**Status:** PROPOSED & READY FOR IMPLEMENTATION  
**Target Platform:** Windows 10/11 x64 (Steam FM 24.4.2 / 24.4.1 / 24.2.0)  
**Workspace:** `D:/FM/to windows/fm-tools-desktop`  
**Architectural Foundation:** Tauri v2 + Rust Core (`fm_core`) + Vite + React 19 + TypeScript + Tailwind CSS  

---

## 1. Executive Summary & Architectural Scope

Dokumen ini mendefinisikan arsitektur teknis, kontrak data biner, logika matematika taktis, serta panduan implementasi langkah demi langkah (*step-by-step*) untuk **Phase 1 Pilot FM24 Assistant Helper**. 

### Batasan Arsitektur & Prinsip Utama
1. **Zero-Regression Guarantee**: Fitur eksisting pada `to windows/fm-tools-desktop` (`TacticsPage.tsx`, `DatabasePage.tsx`, `PlayerLabPage.tsx`) tidak boleh mengalami modifikasi logika alur kerja. Modul baru diisolasi pada rute `/match-intel` dan `/development`.
2. **Safe Read-Only Memory Driver**: Seluruh data dibaca langsung dari heap 64-bit proses `fm.exe` menggunakan Win32 API (`OpenProcess`, `ReadProcessMemory`) dengan hak akses `PROCESS_VM_READ | PROCESS_QUERY_INFORMATION`. Tidak ada injeksi DLL, tidak ada modifikasi memori yang berbahaya, dan tidak membutuhkan ekspor file HTML/CSV manual (*Zero-Export Architecture*).
3. **Raw Precision Data**: Atribut tersembunyi (*Professionalism, Ambition, Consistency, Injury Proneness, CA, PA, RPA*) disajikan secara eksak (skala 1–20 dan 1–200) tanpa abstraksi samar.
4. **Actionable Tactical Guidance**: Menghasilkan rekomendasi taktik hibrida: *Surgical Micro-Tweaks* (Opposition Instructions & 1–2 Team Instructions) sebagai prioritas utama untuk menjaga *tactical familiarity*, serta *Structural Overhaul Alert* jika simulasi membuktikan formasi baru memiliki keunggulan drastis ($\Delta \text{Win Rate} \ge 15\%$).

```
+----------------------------------------------------------------------------------------------------+
|                                    SISTEM END-TO-END PIPELINE                                      |
+----------------------------------------------------------------------------------------------------+
| [TARGET PROCESS: fm.exe (PID 64-bit)]                                                              |
|   • Heap memori global table (RVA 0x642cc70 / 0x642ec80)                                           |
|   • PeopleVector: 206k raw entities -> 61.5k pemain aktif (VTable 2 & 3)                           |
|   • Fixture & Active Schedule Heap Pointers                                                        |
+----------------------------------------------------------------------------------------------------+
                                               │
                                               │ Win32 ReadProcessMemory (<700ms)
                                               ▼
+----------------------------------------------------------------------------------------------------+
| [RUST CORE: crates/fm-core (src-tauri/src/fm_core)]                                                |
|   ├── driver.rs          : Safe memory handle management                                           |
|   ├── scanner.rs         : PID hooking & global table verification (Continents == 7 && Inj == 28)  |
|   ├── database.rs        : SQLite In-Memory Player DB (Query <1ms)                                 |
|   ├── match_intel.rs     : [NEW] Opponent fixture resolver, flaw evaluator & OIs generator          |
|   └── development.rs     : [NEW] Hidden attribute decoder, dynamic mentoring & CA budget optimizer |
+----------------------------------------------------------------------------------------------------+
                                               │
                                               │ Tauri v2 IPC Bridge (Type-safe RPC via specta)
                                               ▼
+----------------------------------------------------------------------------------------------------+
| [FRONTEND LAYER: Vite + React 19 + React Router]                                                   |
|   ├── Header.tsx         : Navigasi tab terintegrasi                                               |
|   ├── /match-intel       : [NEW] MatchIntelPage.tsx (Pre-Match Opponent Room & OIs Cheatsheet)     |
|   └── /development       : [NEW] DevelopmentPage.tsx (Raw Precision Wonderkid & Mentoring Board)  |
+----------------------------------------------------------------------------------------------------+
```

---

## 2. Modul 1: Next Match Scouting & Opponent Intel (`/match-intel`)

Tujuan: Memberikan ruang persiapan taktis pra-laga yang otomatis mendeteksi lawan berikutnya, membongkar titik lemah lawan secara fisik/mental, dan menerbitkan kartu instruksi *Opposition Instructions* (OIs) yang siap diterapkan di FM24.

### 2.1 Alur Kerja Teknis (Step-by-Step)

```
[LANGKAH 1: Auto-Detect Fixture]
  fm_core memindai pointer jadwal aktif pada user club atau calendar manager di RAM.
  -> Output: Opponent Club ID (uint32) & Match Date (DateStruct).

[LANGKAH 2: Ekstraksi Skuad & Taktik Lawan]
  Query InMemoryPlayerDb untuk pemain dengan club_id == Opponent Club ID.
  Filter 11 starter + cadangan utama lawan.
  Ekstrak atribut kunci: Pace, Acc, Jump, Comp, First Touch, Pass, Bravery, Kaki Dominan.

[LANGKAH 3: Evaluasi 5 Vektor Celah Lawan (Vulnerability Evaluator)]
  1. Vektor Bek Lambat (Pace Gap vs Striker Anda).
  2. Vektor Blunder Pressing (Composure/First Touch CB & DM lawan <= 10).
  3. Vektor Duel Udara (Jumping Reach CB lawan <= 12 vs ST Anda >= 14).
  4. Vektor Kaki Tunggal (Winger/FB lawan dominan satu kaki).
  5. Vektor Kekosongan Sayap (Formasi sempit lawan tanpa winger murni).

[LANGKAH 4: Komputasi Hibrida (Surgical vs Overhaul)]
  Jalankan simulasi 100 ronde Monte Carlo:
  - Hitung P_base (Taktik saat ini).
  - Hitung P_tweak (Taktik saat ini + Surgical OIs + 1-2 TI).
  - Hitung P_overhaul (Formasi alternatif terbaik).
  Evaluasi: Jika (P_overhaul - P_tweak) >= 15% -> Nyalakan Flag Overhaul.

[LANGKAH 5: Render UI Cheatsheet]
  Tampilkan kartu 3 Celah Utama, Tabel OIs Siap Input, dan Rekomendasi Instruksi Tim.
```

### 2.2 Aturan Deteksi Celah & Rumus Penentuan OIs

#### A. Matriks Opposition Instructions (OIs) Otomatis
Setiap pemain lawan dievaluasi secara individual menggunakan threshold berikut:

| Kategori Target | Kondisi Atribut Pemain Lawan | Output OIs | Reasoning Taktikal |
|---|---|---|---|
| **Nervous Outlet (CB/DM)** | `Composure <= 10` ATAU `First Touch <= 10` | `triggerPress: 'Always'` | Menghukum penguasaan bola lini belakang lawan; memaksa salah operan atau panik membuang bola. |
| **Creative Maestro (AMC/MC)** | `Vision >= 14` & `Passing >= 14` & `Composure >= 13` | `tightMarking: 'Always'` | Mengisolasi pengatur serangan utama agar tidak memiliki ruang waktu membagi bola. |
| **Fragile / Low Bravery** | `Bravery <= 8` ATAU `InjuryProneness >= 14` | `tackling: 'Harder'` | Memenangkan duel perebutan bola 50-50 dan merusak konsentrasi lawan. |
| **One-Footed Winger (Kanan)** | `RightFoot >= 16` & `LeftFoot <= 9` | `showOntoFoot: 'Left Foot'` | Memaksa pemain sayap menggunakan kaki lemah sehingga akurasi crossing/tembakannya anjlok. |
| **One-Footed Winger (Kiri)** | `LeftFoot >= 16` & `RightFoot <= 9` | `showOntoFoot: 'Right Foot'` | Memaksa pemain sayap menggunakan kaki lemah. |
| **Safe Players** | Tidak memenuhi kriteria di atas | `Default` | Tidak memberikan instruksi berlebih agar struktur pertahanan sendiri tidak bocor (*anti over-pressing*). |

#### B. Logika Keputusan Rekomendasi Taktik (Hybrid Decision Logic)
1. **Surgical Tweaks (Default)**:
   - Jika $\Delta \text{Win Rate} < 15\%$, sistem merekomendasikan:
     - Pertahankan formasi dasar Anda (menjaga *Tactical Familiarity* 100%).
     - Terapkan tabel OIs di atas.
     - Terapkan 1–2 *Team Instructions*:
       - Jika bek lawan lambat (`Pace <= 11`): Tambahkan `Pass Into Space`.
       - Jika bek lawan pendek/lemah udara (`Jump <= 12`): Tambahkan `Float Crosses`.
       - Jika lawan bermain sempit: Tambahkan `Focus Play Down Flanks`.
2. **Structural Overhaul Alert (Kondisi Luar Biasa)**:
   - Jika $P_{\text{overhaul}} - P_{\text{tweak}} \ge 15\%$, sistem menampilkan **Banner Peringatan Oranye**:
     - Memaparkan titik kegagalan struktur saat ini (misal: "Formasi 4-3-3 Anda kekurangan jumlah pemain di lini tengah saat menghadapi 4-4-2 Narrow Diamond, risiko kalah ball possession 78%").
     - Merekomendasikan alternatif formasi (misal: "Beralih ke 3-4-2-1 Box Midfield untuk mengunci lini tengah").
     - Menyajikan simulasi proyeksi win rate komparatif.

---

## 3. Modul 2: Squad Development & Mentoring Radar (`/development`)

Tujuan: Memaksimalkan aset wonderkid melalui pemantauan atribut tersembunyi eksak, optimasi anggaran CA, serta alur matchmaking mentoring dinamis.

### 3.1 Alur Kerja Teknis (Step-by-Step)

```
[LANGKAH 1: Filter Skuad Berbasis Umur & Potensi]
  fm_core memindai skuad klub user.
  Kelompokkan pemain:
  - Wonderkids / Talenta Muda: Usia <= 21 tahun dengan PA - CA >= 20.
  - Senior Mentors: Usia >= 24 tahun dengan Professionalism >= 15.

[LANGKAH 2: Decoding Atribut Tersembunyi (Raw Precision)]
  Ekstrak byte memory dari PersonBase:
  - +0x78..+0x7F: Professionalism, Ambition, Loyalty, Pressure, Sportsmanship, Temperament.
  - TFMPlayingData: Consistency, Important Matches, Injury Proneness, CA, PA.
  - Hitung RPA (Realistic Potential Ability) menggunakan formula deterministik.

[LANGKAH 3: Klasifikasi Development Health]
  - Hijau (Fast-Track)    : Professionalism >= 15 & Ambition >= 12.
  - Kuning (Needs Guidance): Professionalism 11 - 14.
  - Merah (Danger / Slacker): Professionalism <= 10 (PA terancam sia-sia).

[LANGKAH 4: Evaluasi Status Skuad Mentoring Dinamis]
  Deteksi keadaan tim:
  - Kasus A (Mentors Available) : Bentuk grup mentoring optimal berbasis kesamaan lini.
  - Kasus B (Mentor Deficit)    : Peringatkan kontaminasi senior buruk + cari 3 mentor murah di DB.
  - Kasus C (Self-Sufficient)   : Wonderkid bermental matang dibebaskan dari kewajiban mentoring.

[LANGKAH 5: Watchdog Menit Bermain & Training Focus]
  - Jika usia 18-21 & penampilan tim utama < 5: Pemicu Loan Alert.
  - Berikan rekomendasi Additional Focus sesuai peran posisi untuk menghemat anggaran CA.
```

### 3.2 Formula & Aturan Matematis Perkembangan Pemain

#### A. Formula Realistic Potential Ability (RPA)
```rust
pub fn compute_rpa(ca: u16, pa: u16, ambition: u8, professionalism: u8, age: i32) -> u16 {
    if pa <= ca {
        return ca;
    }
    let headroom = (pa - ca) as f32;
    // Professionalism memiliki bobot 60%, Ambition 40%
    let ethic = (professionalism.clamp(1, 20) as f32 * 0.6 + ambition.clamp(1, 20) as f32 * 0.4) / 20.0;
    let age_factor = if age <= 21 {
        0.85
    } else if age <= 24 {
        0.70
    } else if age <= 27 {
        0.45
    } else {
        0.15
    };
    let factor = (ethic * age_factor).clamp(0.1, 0.95);
    let gain = (headroom * factor).round() as u16;
    ca + gain
}
```

#### B. Dynamic Mentoring Allocation Rules
1. **Grup Mentoring Ideal (1 Mentor : 2-3 Mentees)**:
   - Mentor harus memiliki `Professionalism >= 15` dan reputasi skuad (*Squad Status*) setara *Team Leader* atau *Influential Player*.
   - Mentees dipasangkan berdasarkan posisi yang berdekatan:
     - Grup Pertahanan: Mentor CB/FB $\rightarrow$ Mentee CB, FB, DM.
     - Grup Kreativitas/Gelandang: Mentor MC/AMC $\rightarrow$ Mentee MC, AMC, Winger.
     - Grup Serangan: Mentor ST/Winger $\rightarrow$ Mentee ST, AML, AMR.
2. **Penanganan Kasus Mentor Deficit (Skuad Muda / Krisis Mentor)**:
   - Jika di skuad tidak ada satu pun pemain senior dengan `Professionalism >= 15`:
     - **Contamination Guard**: Berikan peringatan keras jika pemain senior berstatus *Team Leader* memiliki `Professionalism <= 10` (berbahaya bagi pemain muda).
     - **Scout Mentor Target**: Secara otomatis mencari 3 pemain bebas transfer / harga murah di `InMemoryPlayerDb` dengan spesifikasi: Usia $\ge 30$ tahun, `Professionalism >= 17`, gaji rendah, untuk direkrut sebagai mentor darurat.

#### C. Watchdog Menit Bermain & Additional Focus
1. **Peringatan Usia 18–21 Tahun**:
   - Berdasarkan aturan engine SI Games: sebelum usia 18 tahun, perkembangan 80% didorong oleh fasilitas latihan. Namun pada usia 18–21 tahun, **menit pertandingan kompetitif menjadi 50% pendorong kenaikan CA**.
   - Jika pemain berusia 18–21 tahun dan tercatat bermain kurang dari 5 kali sebagai starter dalam setengah musim, tool menampilkan **Badge Oranye**: *"LOAN ALERT: Menit bermain minim menghambat lonjakan CA. Pinjamkan ke klub dengan garansi Regular Starter."*
2. **Konservasi Anggaran Bobot CA (Additional Focus Advisor)**:
   - Winger muda: Fokus **`Quickness`** (Pace & Acceleration) sebelum usia 22 tahun.
   - Gelandang muda: Fokus **`Final Third`** atau **`Passing`**.
   - Bek muda: Fokus **`Defensive Positioning`** atau **`Aerial`**.

---

## 4. Spesifikasi Skema Data (Data Contracts)

### 4.1 Rust Data Structures (`src-tauri/src/fm_core/types.rs`)

```rust
use serde::{Deserialize, Serialize};

// --- MODUL 1: MATCH INTEL ---
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpponentExploits {
    pub club_id: u32,
    pub club_name: String,
    pub formation_name: String,
    pub danger_rating: u8, // 1 - 100
    pub top_3_weaknesses: Vec<OpponentWeakness>,
    pub opposition_instructions: Vec<OppositionInstructionRecord>,
    pub tactical_tweak: TacticalTweakDecision,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpponentWeakness {
    pub title: String,
    pub description: String,
    pub category: String, // "slow_defense", "nervous_outlet", "aerial_weakness", "one_footed_flank", "flank_vacuum"
    pub target_player_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OppositionInstructionRecord {
    pub player_uid: u32,
    pub player_name: String,
    pub position: String,
    pub tight_marking: String, // "Always", "Never", "Default"
    pub trigger_press: String, // "Always", "Never", "Default"
    pub tackling: String,      // "Harder", "Ease Off", "Default"
    pub show_onto_foot: String,// "Left Foot", "Right Foot", "Weaker Foot", "None"
    pub reasoning: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TacticalTweakDecision {
    pub is_overhaul_recommended: bool,
    pub current_tactic_win_prob: f32,
    pub tweak_tactic_win_prob: f32,
    pub overhaul_formation_name: Option<String>,
    pub overhaul_win_prob: Option<f32>,
    pub recommended_team_instructions: Vec<String>,
    pub overhaul_reasoning: Option<String>,
}

// --- MODUL 2: DEVELOPMENT ---
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlayerDevelopmentRecord {
    pub uid: u32,
    pub name: String,
    pub age: u8,
    pub position: String,
    pub ca: u16,
    pub pa: u16,
    pub rpa: u16,
    pub headroom: i16,
    pub health_category: String, // "fast_track", "needs_guidance", "danger_slacker"
    pub personality: RawPersonalityMetrics,
    pub competitive_hidden: RawCompetitiveMetrics,
    pub recommended_training_focus: String,
    pub loan_alert: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawPersonalityMetrics {
    pub professionalism: u8,
    pub ambition: u8,
    pub determination: u8,
    pub loyalty: u8,
    pub pressure: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawCompetitiveMetrics {
    pub consistency: u8,
    pub important_matches: u8,
    pub injury_proneness: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MentoringBlueprint {
    pub squad_state: String, // "mentors_available", "mentor_deficit"
    pub groups: Vec<MentoringGroup>,
    pub transfer_recommendations: Vec<MentorTransferTarget>,
    pub contamination_warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MentoringGroup {
    pub group_name: String,
    pub mentor_name: String,
    pub mentor_uid: u32,
    pub mentor_professionalism: u8,
    pub mentee_names: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MentorTransferTarget {
    pub uid: u32,
    pub name: String,
    pub age: u8,
    pub club: String,
    pub professionalism: u8,
    pub estimated_value: String,
}
```

### 4.2 Registrasi Tauri Commands Baru (`src-tauri/src/lib.rs`)
```rust
#[tauri::command]
pub fn cmd_get_next_match_intel(db: State<'_, InMemoryPlayerDb>) -> Result<OpponentExploits, String>;

#[tauri::command]
pub fn cmd_get_squad_development_radar(db: State<'_, InMemoryPlayerDb>) -> Result<Vec<PlayerDevelopmentRecord>, String>;

#[tauri::command]
pub fn cmd_get_mentoring_blueprint(db: State<'_, InMemoryPlayerDb>) -> Result<MentoringBlueprint, String>;
```

---

## 5. Rencana Implementasi Langkah Demi Langkah (Step-by-Step Implementation Roadmap)

```
===================================================================================
FASE 1: BACKEND EXTENSION (Rust Engine & Evaluators)
===================================================================================
Langkah 1.1: Bangun modul `src-tauri/src/fm_core/match_intel.rs`
  - Input: Driver memori & state InMemoryPlayerDb.
  - Tindakan: Resolusi jadwal aktif lawan, evaluasi 5 celah kelemahan, komputasi OIs.
  - Expected: Function `evaluate_next_match_intel()` mengembalikan struct `OpponentExploits` secara deterministik.

Langkah 1.2: Bangun modul `src-tauri/src/fm_core/development.rs`
  - Input: State InMemoryPlayerDb untuk pemain klub user.
  - Tindakan: Kalkulasi RPA, evaluasi status kesehatan kepribadian wonderkid, matchmaking grup mentoring dinamis, generator alert menit bermain.
  - Expected: Function `evaluate_squad_development()` & `generate_mentoring_blueprint()` mengembalikan data terstruktur.

Langkah 1.3: Ekspos Tauri Commands di `src-tauri/src/lib.rs` & Registrasi IPC
  - Input: Fungsi-fungsi evaluasi di atas.
  - Tindakan: Daftarkan `cmd_get_next_match_intel`, `cmd_get_squad_development_radar`, dan `cmd_get_mentoring_blueprint`.
  - Expected: `cargo check` & `cargo test` lulus tanpa error kompilasi.

===================================================================================
FASE 2: FRONTEND BRIDGE & TYPES (TypeScript Layer)
===================================================================================
Langkah 2.1: Buat file skema tipe data `src/types/assistant.ts`
  - Input: Kontrak data dari bagian 4.
  - Tindakan: Definisikan interface `OpponentExploits`, `PlayerDevelopmentRecord`, `MentoringBlueprint`.
  - Expected: Zero type errors saat di-import oleh layer bridge.

Langkah 2.2: Tambahkan API Invoke di `src/bridge/tauriDesktopApi.ts`
  - Tindakan: Implementasikan wrapper function:
    - `getNextMatchIntel(): Promise<OpponentExploits>`
    - `getSquadDevelopmentRadar(): Promise<PlayerDevelopmentRecord[]>`
    - `getMentoringBlueprint(): Promise<MentoringBlueprint>`
  - Expected: Menyediakan mock fallback jika dijalankan di browser biasa (development mode).

===================================================================================
FASE 3: UI PAGES & ROUTING (Vite + React 19)
===================================================================================
Langkah 3.1: Tambahkan Rute Baru di `src/App.tsx` & Tab Navigasi di `src/components/Header.tsx`
  - Tindakan: Daftarkan `/match-intel` dan `/development` menggunakan React `lazy` routing. Tambahkan tombol tab pada Header.
  - Expected: Halaman lama (`/`, `/database`, `/player-matrix`) tidak berubah 1 bit pun. Tab baru dapat diklik dengan transisi mulus.

Langkah 3.2: Buat Halaman `src/pages/MatchIntelPage.tsx`
  - Komponen:
    1. Header Kartu Pertandingan: Nama Klub Lawan, Formasi, Danger Score.
    2. Overhaul Alert Banner (Tampil hanya jika delta >= 15%).
    3. Grid 3 Kartu Celah Utama (Slow CB, Nervous Outlet, One-Footed Flank, dll.).
    4. Tabel Interaktif Opposition Instructions (OIs) Cheatsheet dengan tombol Copy-to-Clipboard.
    5. Panel Rekomendasi Tweak Instruksi Tim.
  - Expected: Tampilan Neo-Brutalist tajam (`rounded-none`, high contrast, border hairline).

Langkah 3.3: Buat Halaman `src/pages/DevelopmentPage.tsx`
  - Komponen:
    1. Sub-Tab: `Wonderkid Radar` dan `Mentoring Blueprint`.
    2. Wonderkid Radar Table: Menampilkan tabel komprehensif angka eksak (CA, PA, RPA, Prof, Amb, Det, Cons, Inj) dengan filter usia dan badge kesehatan mental (Hijau/Kuning/Merah).
    3. Panel Rekomendasi Additional Training Focus & Loan Alerts.
    4. Mentoring Board: Kartu visual grup mentoring (Mentor vs Mentees) atau Banner Mentor Deficit & Rekomendasi Target Transfer.
  - Expected: Data angka eksak tersaji bersih, cepat, dan responsif.

===================================================================================
FASE 4: VERIFIKASI END-TO-END & UJI REGRESI
===================================================================================
Langkah 4.1: Uji Kompilasi & Unit Test
  - Eksekusi: `bun run test` (Vitest) dan `cargo test` di backend.
  - Expected: Semua test eksisting dan test baru lulus 100%.

Langkah 4.2: Live Process Verification terhadap `fm.exe`
  - Eksekusi: Hubungkan ke proses FM24 aktif.
  - Expected: Auto-detect lawan mendeteksi klub lawan berikutnya; data wonderkid dan atribut tersembunyi terbaca persis sesuai savegame nyata.
```

---

## 6. Kriteria Keberhasilan (Acceptance Criteria)

Sebuah rilis Phase 1 Pilot dinyatakan **SELESAI dan STABIL** jika memenuhi seluruh kriteria berikut:

1. **Auto-Detect Responsif**: Saat user berada pada savegame FM24, halaman `/match-intel` langsung menampilkan identitas klub lawan berikutnya dalam waktu $< 200$ milidetik tanpa intervensi manual.
2. **OIs Cheatsheet Presisi**: Tabel instruksi lawan memuat nama pemain lawan yang valid beserta instruksi spesifik (*Trigger Press / Tight Mark / Show Weak Foot*) yang relevan dengan atribut pemain tersebut.
3. **Logika Hibrida Akurat**: Jika taktik user sudah cukup solid, tool menyarankan *Surgical Tweaks*; jika taktik user terancam hancur secara struktural, tool memunculkan *Structural Overhaul Alert*.
4. **Data Eksak Tanpa Reduksi**: Halaman `/development` menampilkan angka mentah *Professionalism, Ambition, Consistency, Injury Proneness, CA, PA, RPA* secara transparan.
5. **Mentoring Engine Adaptif**: Jika ada mentor senior, sistem otomatis menyusun grup; jika tidak ada, sistem mengeluarkan rekomendasi pengamanan dan target transfer mentor.
6. **Zero Regression**: Rute `/` (Tactical Builder), `/database`, dan `/player-matrix` berjalan normal tanpa perubahan perilaku atau tampilan.

---
*Spesifikasi teknis ini disetujui sebagai acuan definitif untuk eksekusi implementasi Phase 1 Pilot.*
