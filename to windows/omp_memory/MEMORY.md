# Knowledge Base & Environment Context

## Local Repositories & Paths
- **FM Tools Desktop**: `D:/FM/to windows/fm-tools-desktop` (migrated from `/home/jepoy/portfolio/FM TOOLS DESKTOP`)
  - Windows dump bundle zip: `D:/FM/to windows/project_zip/fm-tools-desktop.zip`
- **Genie Scout Tools**: `C:/FM Genie Scout 24/` & `D:/FM/to windows/genie_scout_tools/`

## FM24 Reverse Engineering Offsets & Verified Struct Layout (FM 24.2.0 - Build 0x1dda12)
- **Target Process**: `fm.exe` 64-bit (`PROCESS_VM_READ | PROCESS_QUERY_INFORMATION` via Win32 FFI `koffi`).
- **Global Table RVA**:
  - FM 24.2.0 (`0x1dda12`): `0x642cc70` (versi aktif saat pengujian)
  - FM 24.3.0 (`0x1e071b`): `0x642ec80`
  - FM 24.4.1 Steam (`0x1f8140`): `0x642ec80`
  - FM 24.4.1 Epic (`0x1f8141`): `0x6458720`
  - FM 24.4.1 GamePass (`0x1f8142`): `0x63c8a60`
  - FM 24.4.2 (`0x1fc423`): `0x642ec80`

## Verified Person Entity Struct Layout (100% Ground Truth Confirmed)
Divalidasi silang secara live dari RAM proses `fm.exe` terhadap 5 screenshot pemain nyata (Camavinga, Valverde, Courtois, Alisson Becker, Unai Simón):
- **Offset `+0x28`** (`uint16`): Current Ability (CA)
- **Offset `+0x2A`** (`uint16`): Potential Ability (PA)
- **Offset `+0x26`** (`uint16`): Condition Fisik (skala 10000 = 100%)
- **Offset `+0xE8`** (`uint64`): Name String Pointer (diawali 4-byte uint32 length prefix diikuti string UTF-8)
- **Offset `+0x30` s.d. `+0x3E`**: 15 Posisi Familiarity (skala raw 1-20).
  * **Posisi Terverifikasi Terkunci**:
    * `+0x37` (Slot 7): **MC** (Tervalidasi Nicolás Gauna = 12 / Competent)
    * `+0x3B` (Slot 11): **AMR** (Tervalidasi Nicolás Gauna = 16 / Accomplished)
    * `+0x3C` (Slot 12): **STC** (Tervalidasi Nicolás Gauna = 20 / Natural)
  * *Catatan Penting*: 12 slot posisi lainnya (+0x30..+0x36, +0x38..+0x3A, +0x3D..+0x3E) belum di-lock dan akan divalidasi nanti dengan sampel pemain lain.
- **Offset `+0x40` s.d. `+0x75`**: Peta 45 Slot Atribut Lengkap (disimpan dalam skala raw 1-100, dibagi 5 untuk skala 1-20 FM):
  - [1] Dribbling
  - [2] Finishing
  - [3] Heading
  - [4] Long Shots
  - [5] Marking
  - [6] Off The Ball
  - [7] Passing
  - [8] Penalty Taking
  - [9] Tackling
  - [10] Vision
  - [11] Handling (GK)
  - [12] Aerial Reach (GK)
  - [13] Command Of Area (GK)
  - [14] Communication (GK)
  - [15] Kicking (GK)
  - [16] Throwing (GK)
  - [17] Anticipation
  - [18] Decisions
  - [19] One On Ones (GK)
  - [20] Positioning
  - [21] Reflexes (GK)
  - [22] First Touch
  - [23] Technique
  - [24] Left Foot Rating (20 jika Preferred = Left)
  - [25] Right Foot Rating (20 jika Preferred = Right)
  - [26] Flair
  - [27] Corners
  - [28] Teamwork
  - [29] Work Rate
  - [30] Long Throws
  - [31] Eccentricity (GK)
  - [32] Rushing Out (GK)
  - [33] Tendency To Punch (GK)
  - [34] Acceleration / Natural Fitness
  - [35] Free Kick Taking
  - [36] Strength
  - [37] Stamina
  - [38] Pace
  - [39] Jumping Reach
  - [40] Leadership
  - [41] Dirtiness / Hidden
  - [42] Agility
  - [43] Bravery
  - [44] Balance
  - [45] Aggression

## UI Design System: Neo-Brutalist / Utilitarian (agenticskills.io)
- **Geometry**: Strict `rounded-none` (0px border radius across all cards, buttons, inputs, pills).
- **Borders**: 1px solid hairline dividers (`#e5e5e5`, `#f0f0f0`, or `#0a0a0a`).
- **Color Palette**: Monochrome high-contrast foundation with a single accent color (#ff5722 / #f97316).
- **Typography**: Dual font hierarchy (Geist Sans / Inter + uppercase tracking-wide monospace for badges/metrics).

## Verified Career & Match Statistics Struct Layout (Catatan Karier di RAM)
Tersimpan dalam struktur berantai per ajang kompetisi berukuran tetap 96–100 byte (0x60 - 0x64):
- **Start Marker**: `uint32 uid1 === uint32 uid2` diikuti byte `0x09`.
- **`+0x00` s.d. `+0x07`** (`uint32[2]`): UID Ganda Pemain.
- **`+0x09`** (`uint32 len` + UTF-8 string): Nama Depan.
- Diikuti (`uint32 len` + UTF-8 string): Nama Belakang.
- **`+0x28`** (`uint32`): Re-anchor UID Pemain.
- **`+0x2C`** (`float32`): Metrik Analitik Unik (xG/90 atau xA/90, misal `0.3464` untuk Nuamah).
- **`+0x34`** (`uint32`): Total Gol (`Gls`).
- **`+0x38`** (`uint32`): Total Assist (`Ast`).
- **`+0x3C`** (`uint64`): Masking delimiter (`0xFFFFFFFFFFFFFFFF`).
- **`+0x44`** (`uint16`): Rata-rata Rating (`Av Rat`, skala int100, misal 721 = 7.21).
- **`+0x46`** (`uint16`): Menit Bermain (`Mins`).
- **`+0x48`** (`uint16`): Starter (`Starts`).
- **`+0x4A`** (`uint16`): Pemain Pengganti (`Subs`).
- **`+0x54`** (`uint16`): Tag Ajang Kompetisi:
  - `0x17` ($23$): Liga Domestik Resmi.
  - `0x50` ($80$): Piala Domestik.
  - `0x57` ($87$): Kompetisi Kontinental (Champions League / Europa).
  - `0x58` ($88$): Pertandingan Internasional (Timnas).
  - `0x5B` ($91$): All Competitions Aggregated Record.
- **`+0x5C`** (`uint16`): Tahun Musim (`SeasonYear`, misal 2024, 2025, 2026).
- **End Delimiter**: `0x00000400` atau awal UID record berikutnya.

## Master Competition & League Heap Architecture
- **Master Heap Region**: `0x81000000` s.d. `0x81fa0000` (ukuran 15.9 MB, mencakup 5.925 kompetisi resmi dunia).
- **Ukuran Struct Kompetisi**: Tetap **`0x510` bytes (1.296 bytes)** dengan stride linier.
- **String Pool Kompetisi**: `0xbb2b0000` s.d. `0xbb450000` (1.38 MB).
- **Offset Parsing Struct Kompetisi (`0x510` bytes)**:
  - `-0x38` (`uint32`): UID Resmi Kompetisi.
  - `+0x00` (`uint64 ptr`): Nama Lengkap Kompetisi (`[uint32 len][UTF-8 string]`).
  - `+0x08` (`uint64 ptr`): Nama Pendek Kompetisi.
  - `+0x10` (`uint64 ptr`): Kode Singkatan 3-huruf (misal `L1`, `BPD`, `FAC`).
  - `+0x18` (`uint64 ptr`): Pointer Asosiasi Negara (`Nation*`).
  - `+0x20` (`uint64 ptr`): Vector Klub Peserta (`std::vector<Club*>`).
  - `+0xB0` (`uint16`): Reputasi Kompetisi.

## Mandatory Identifier Biner Pemain vs Non-Pemain / Staf (Verified 29 Okt 2026 - PID 15504)
Divalidasi secara langsung dari live RAM `fm.exe` membandingkan Erling Haaland (Pemain) vs Joel Glazer (Owner), Alex Ferguson (Director), Michael Carrick (Manager):
1. **VTable Pointer pada Offset `+0xC8`**:
   * `VTable(+0xC8) >= 0x140000000 && VTable(+0xC8) < 0x148000000` $\implies$ **PEMAIN ASLI** (`TFMPlayer`).
   * `VTable(+0xC8) == 0x0` $\implies$ **NON-PEMAIN / STAF** (Owner, Director, Manager, Coach, Scout).
2. **Payload Block `+0x10` s.d. `+0x25`**:
   * Pemain: 24-byte payload simulasi pertandingan padat biner non-zero.
   * Staf: 100% Zero (`0x00 00 00 00...`).
3. **Condition & CA**:
   * Pemain: `Condition (+0x26) > 0` dan `CA (+0x28) > 0`.
   * Staf: `Condition == 0` dan `CA == 0`.
*Dokumen Evidence Lengkap*: `to windows/evidence/MANDATORY_IDENTIFIER_PLAYER_VS_STAFF.md`.
