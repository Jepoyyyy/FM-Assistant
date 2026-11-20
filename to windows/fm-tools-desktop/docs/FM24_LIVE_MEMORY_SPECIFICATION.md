# FM24 Live Memory Architecture & Reverse Engineering Specification

Dokumentasi ini adalah "ingatan permanen" (memory context) untuk AI Assistant / Developer di Windows maupun Linux yang melanjutkan pengembangan modul live memory FM24.

---

## 1. Lingkungan & Proses Target
- **Nama Proses:** `fm.exe` (Football Manager 2024, Windows x64 PE32+).
- **Arsitektur:** 64-bit (`x86-64`).
- **Base Address:** Dinamis (ASLR), umumnya `0x140000000` atau dialokasikan di atas 4GB.
- **Hak Akses Win32:** `PROCESS_VM_READ | PROCESS_QUERY_INFORMATION` (Read-only, aman dari anti-cheat/crash).

---

## 2. Peta Offset & Build FM24 Terverifikasi (Genie Scout Reverse Engineering)

Tabel pointer global dihitung dari: `BaseAddress(fm.exe) + GlobalTableRVA`.

| Versi Game | Build ID (Hex) | Build ID (Decimal) | Global Table RVA | Catatan |
|---|---|---|---|---|
| **FM 24.4.2** | `0x1fc423` | 2081827 | `0x642ec80` | Versi resmi terakhir Steam / Epic |
| **FM 24.4.1** | `0x1f8140` | 2064704 | `0x642ec80` | Steam |
| **FM 24.4.1** | `0x1f8141` | 2064705 | `0x6458720` | Epic Games |
| **FM 24.4.1** | `0x1f8142` | 2064706 | `0x63c8a60` | GamePass / Microsoft Store |
| **FM 24.3.0** | `0x1e071b` | 1967899 | `0x642ec80` | Winter Update |
| **FM 24.2.0** | `0x1dda12` | 1956370 | `0x642cc70` | Versi aktif user saat ini |

---

## 3. Struktur Vektor Data di RAM

Pada base `TargetTableAddress = BaseAddress + GlobalTableRVA`:

### A. Tactic Vector (Relatif `-0x70` / `TargetTableAddress - 0x70`)
- **Tipe Data:** `std::vector<Tactic*>`
- **Ukuran:** 3 elemen pointer (24 bytes): Tactic 1 (`+0x0`), Tactic 2 (`+0x8`), Tactic 3 (`+0x10`).
- **Struktur Objek Tactic:**
  - Offset `+0x70`: Mentality (1 byte enum: 0=Very Defensive, 1=Defensive, 2=Cautious, 3=Balanced, 4=Positive, 5=Attacking, 6=Very Attacking).
  - Offset `+0x0` s.d. `+0x1B0`: Slot-slot formasi. Tiap slot berukuran **24 bytes**:
    - `DWORD 0`: Player UID (`0xFFFFFFFF` jika kosong / unassigned)
    - `DWORD 2`: Posisi & Koordinat Lapangan (`0x00YYXXPP`):
      - Byte 0: Posisi enum
      - Byte 1: Raw X (0–20) -> Dikalibrasi ke Pitch %: `Math.round((rawX / 20) * 76 + 12)`
      - Byte 2: Raw Y (0–6) -> Dikalibrasi ke Pitch %: `Math.round((rawY / 6) * 78 + 10)`
      - Byte 3: Role & Duty

### B. Team & Squad Vector (Relatif `-0x18` / `TargetTableAddress - 0x18`)
- **Tipe Data:** `std::vector<Team*>`
- **Ukuran:** 2 elemen pointer (Senior Squad & U21/Reserves).
- Di dalam objek Tim, terdapat inner vector yang memuat pointer ke seluruh pemain skuad aktif (`0x458` bytes per pemain).

### C. People Database (Relatif `+0xB0`)
- Memuat pointer RVA entitas database global.
- Dereference: `BaseAddress + RVA + 0x80` -> menuju `std::vector<Person*>` (seluruh database pemain dunia).

---

## 4. Struktur Pemain (Verified Person Entity Struct Layout)

Terverifikasi secara live dari proses `fm.exe` (PID 24064, FM 24.2.0) dan divalidasi silang 100% terhadap screenshot in-game pemain kelas dunia (*Eduardo Camavinga*, *Federico Valverde*, *Thibaut Courtois*, *Alisson Becker*, dan *Unai Simón*):

### A. Field Inti Pemain:
* **Offset `+0x28`** (`uint16`): **Current Ability (CA)** (1–200).
* **Offset `+0x2A`** (`uint16`): **Potential Ability (PA)** (1–200).
* **Offset `+0x26`** (`uint16`): **Kondisi Fisik** (Skala 10.000 = 100%).
* **Offset `+0xE8`** (`uint64`): **Pointer String Nama Lengkap** (Diawali 4-byte `uint32 length` diikuti string UTF-8 nama asli pemain).

### B. Familiaritas Posisi (Offset `+0x30` s.d. `+0x3E`):
Terdapat 15 byte familiaritas posisi: `GK, DC, DL, DC, DR, WBL, WBR, DM, ML, MC, MR, AML, AMC, AMR, STC`.
* Nilai `20` = Natural (Alami)
* Nilai `14 - 17` = Accomplished

### C. Peta 45 Slot Atribut Lengkap (Offset `+0x40` s.d. `+0x75`):
Atribut disimpan dalam skala 0–100 di RAM, dikonversi ke skala 1–20 FM dengan rumus `Math.round(val / 5)`:
* **Slot [1]** (`+0x40`): Dribbling
* **Slot [2]** (`+0x41`): Finishing
* **Slot [3]** (`+0x42`): Heading
* **Slot [4]** (`+0x43`): Long Shots
* **Slot [5]** (`+0x44`): Marking
* **Slot [6]** (`+0x45`): Off The Ball
* **Slot [7]** (`+0x46`): Passing
* **Slot [8]** (`+0x47`): Penalty Taking
* **Slot [9]** (`+0x48`): Tackling
* **Slot [10]** (`+0x49`): Vision
* **Slot [11]** (`+0x4A`): Handling *(Kiper - Terkonfirmasi Alisson 16, Courtois 16, Simón 14)*
* **Slot [12]** (`+0x4B`): Aerial Reach *(Kiper - Terkonfirmasi Alisson 15, Courtois 20, Simón 16)*
* **Slot [13]** (`+0x4C`): Command Of Area *(Kiper - Terkonfirmasi Alisson 13, Courtois 16, Simón 15)*
* **Slot [14]** (`+0x4D`): Communication *(Kiper - Terkonfirmasi Alisson 14, Courtois 14, Simón 15)*
* **Slot [15]** (`+0x4E`): Kicking *(Kiper - Terkonfirmasi Alisson 15, Courtois 16, Simón 13)*
* **Slot [16]** (`+0x4F`): Throwing *(Kiper - Terkonfirmasi Alisson 15, Courtois 17, Simón 15)*
* **Slot [17]** (`+0x50`): Anticipation
* **Slot [18]** (`+0x51`): Decisions
* **Slot [19]** (`+0x52`): One On Ones *(Kiper - Terkonfirmasi Alisson 18, Courtois 18, Simón 16)*
* **Slot [20]** (`+0x53`): Positioning
* **Slot [21]** (`+0x54`): Reflexes *(Kiper - Terkonfirmasi Alisson 17, Courtois 19, Simón 16)*
* **Slot [22]** (`+0x55`): First Touch
* **Slot [23]** (`+0x56`): Technique
* **Slot [24]** (`+0x57`): Left Foot Rating *(20 jika Preferred Foot = Left)*
* **Slot [25]** (`+0x58`): Right Foot Rating *(20 jika Preferred Foot = Right)*
* **Slot [26]** (`+0x59`): Flair
* **Slot [27]** (`+0x5A`): Corners
* **Slot [28]** (`+0x5B`): Teamwork
* **Slot [29]** (`+0x5C`): Work Rate
* **Slot [30]** (`+0x5D`): Long Throws
* **Slot [31]** (`+0x5E`): Eccentricity *(Kiper - Terkonfirmasi Alisson 12, Courtois 5, Simón 13)*
* **Slot [32]** (`+0x5F`): Rushing Out *(Kiper - Terkonfirmasi Alisson 16, Courtois 12, Simón 13)*
* **Slot [33]** (`+0x60`): Tendency To Punch *(Kiper - Terkonfirmasi Alisson 14, Courtois 6, Simón 9)*
* **Slot [34]** (`+0x61`): Acceleration / Natural Fitness
* **Slot [35]** (`+0x62`): Free Kick Taking
* **Slot [36]** (`+0x63`): Strength
* **Slot [37]** (`+0x64`): Stamina
* **Slot [38]** (`+0x65`): Pace
* **Slot [39]** (`+0x66`): Jumping Reach
* **Slot [40]** (`+0x67`): Leadership
* **Slot [41]** (`+0x68`): Dirtiness / Hidden
* **Slot [42]** (`+0x69`): Agility
* **Slot [43]** (`+0x6A`): Bravery *(Terkonfirmasi Alisson 14, Courtois 15, Camavinga 15, Simón 12)*
* **Slot [44]** (`+0x6B`): Balance
* **Slot [45]** (`+0x6C`): Aggression
---

## 5. Sinkronisasi ke FM Tools Desktop
- **ID Alignment Invariant:** `player.id` HARUS sama persis dengan `slot.assignedPlayerId`. Jika berbeda, pemain akan terlempar ke daftar cadangan (Sub) dan lingkaran formasi di lapangan akan kosong bertanda `+`.
- **Eksekusi Desktop:**
  1. `bun install`
  2. `bun run build:electron`
  3. `bun run desktop`

---

## 6. Struktur Catatan Karier & Statistik Pertandingan di RAM (Career Records)
Tersimpan dalam struktur berantai per ajang kompetisi berukuran tetap 96–100 byte (`0x60` – `0x64`):
* **Start Marker**: `uint32 uid1 === uint32 uid2` diikuti byte `0x09`.
* **`+0x00` s.d. `+0x07`** (`uint32[2]`): UID Ganda Pemain.
* **`+0x09`** (`uint32 len` + UTF-8 string): Nama Depan.
* Diikuti (`uint32 len` + UTF-8 string): Nama Belakang.
* **`+0x28`** (`uint32`): Re-anchor UID Pemain.
* **`+0x2C`** (`float32`): Metrik Analitik Unik (`xG/90` atau `xA/90`, misal `0.3464` untuk Nuamah).
* **`+0x34`** (`uint32`): Total Gol (`Gls`).
* **`+0x38`** (`uint32`): Total Assist (`Ast`).
* **`+0x3C`** (`uint64`): Masking delimiter (`0xFFFFFFFFFFFFFFFF`).
* **`+0x44`** (`uint16`): Rata-rata Rating (`Av Rat`, skala integer $\times 100$, misal 721 = 7.21).
* **`+0x46`** (`uint16`): Menit Bermain (`Mins`).
* **`+0x48`** (`uint16`): Starter (`Starts`).
* **`+0x4A`** (`uint16`): Pemain Pengganti (`Subs`).
* **`+0x54`** (`uint16`): Tag Ajang Kompetisi:
  * `0x17` ($23$): Liga Domestik Resmi.
  * `0x50` ($80$): Piala Domestik.
  * `0x57` ($87$): Kompetisi Kontinental (Champions League / Europa).
  * `0x58` ($88$): Pertandingan Internasional (Timnas).
  * `0x5B` ($91$): All Competitions Aggregated Record.
* **`+0x5C`** (`uint16`): Tahun Musim (`SeasonYear`, misal 2024, 2025, 2026).
* **End Delimiter**: `0x00000400` atau awal UID record berikutnya.

---

## 7. Master Competition & League Heap Architecture
* **Master Heap Region**: `0x81000000` s.d. `0x81fa0000` (ukuran 15.9 MB, mencakup 5.925 kompetisi resmi dunia).
* **Ukuran Struct Kompetisi**: Tetap **`0x510` bytes (1.296 bytes)** dengan stride linier teratur.
* **String Pool Kompetisi**: `0xbb2b0000` s.d. `0xbb450000` (1.38 MB).
* **Peta Offset Parsing Struct Kompetisi (`0x510` bytes)**:
  * `-0x38` (`uint32`): UID Resmi Kompetisi.
  * `+0x00` (`uint64 ptr`): Nama Lengkap Kompetisi (`[uint32 len][UTF-8 string]`).
  * `+0x08` (`uint64 ptr`): Nama Pendek Kompetisi.
  * `+0x10` (`uint64 ptr`): Kode Singkatan 3-huruf (misal `L1`, `BPD`, `FAC`).
  * `+0x18` (`uint64 ptr`): Pointer Asosiasi Negara (`Nation*`).
  * `+0x20` (`uint64 ptr`): Vector Klub Peserta (`std::vector<Club*>`).
  * `+0xB0` (`uint16`): Reputasi Kompetisi.
