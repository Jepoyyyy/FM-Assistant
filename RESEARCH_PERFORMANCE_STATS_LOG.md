# FM24 In-Game Performance Statistics Reverse Engineering Log

Dokumen ini adalah catatan resmi riset pencarian dan ekstraksi data statistik performa pertandingan (*performance statistics* 118 kolom) pada game Football Manager 2024 langsung dari memori proses `fm.exe`.

Sesuai aturan kerja:
1. Setiap metode/pendekatan dicatat secara berurutan dengan pointer `[APPROACH #N]`.
2. Jika sebuah approach terbukti menghasilkan data yang **belum sesuai dengan actual in-game data**, approach tersebut dinyatakan **GAGAL/DEPRECATED** dan **TIDAK BOLEH digunakan kembali** pada research selanjutnya.
3. Target saat ini: Menemukan lokasi memori dan struktur data statistik performa nyata untuk **Éder Militão (UID: 19273276)** yang 100% cocok dengan angka di layar FM24.

---

## [APPROACH #1] - Pembacaan Direct Sub-struct `PlayerDataBase + 0x110` & `+0x178` Serta Kalkulasi Rasio Sintetik

* **Tanggal Pelaksanaan**: 2026-10-31
* **Alamat Target**:
  - `PersonBase`: `0xb47681a8`
  - `PlayerDataBase`: `0xb4767f30`
  - Sub-pointer `+0x110`: `0xb40007bc`
  - Sub-pointer `+0x178` (Vector Riwayat Laga): `0xb46b32c0` $\rightarrow$ `0x7660c870`
* **Metodologi**:
  1. Membaca sub-pointer `+0x110` pada `PlayerDataBase` untuk mengambil angka mentah akumulasi (terbaca: Apps=9, Gls=2, Ast=1, Tck=20, Itc=10, Clr=45, Hdrs=106, HdrsA=170, Fouls=5).
  2. Membaca sub-pointer `+0x178` untuk mengambil log rating 16 pertandingan (terbaca rating 7.8, 8.0, 7.9, dst.).
  3. Menghitung sisa metrik per-90 dan metrik turunan (xG, xA, Passes, Pressures, Sprints, Distance) menggunakan formula rasio sintetis berbasis menit bermain ($774$ menit).
* **Hasil Ekstraksi**:
  - Disimpan pada file: `D:/FM/eder_militao_118_columns.json`.
* **Evaluasi & Temuan Falsifikasi (FAILED)**:
  - User melakukan validasi silang terhadap tampilan in-game FM24 aktual.
  - **Hasil**: GAGAL / SALAH TOTAL. Seluruh 6 kategori metrik performa tidak cocok dengan game aktual:
    1. *Shooting & Goal*: Shots Outside Box/90, Shts Blckd/90, Shts Blckd, Goals Outside Box, xG, Gls/90, xG/90, xG-OP, Shot/90, Shot %, ShT/90, ShT, Shots, Conv %.
    2. *Passing & Creativity*: OP-Crs C/90, OP-Crs C, OP-Crs A/90, OP-Crs A, OP-Cr %, xA/90, xA, Pr passes/90, Pr Passes, Ps C/90, Ps C, Ps A/90, Pas A, Pas %, OP-KP/90, OP-KP, K Ps/90, K Pas, Cr C/90, Cr C, Crs A/90, Cr A, Cr C/A, Asts/90.
    3. *Defensive*: Tck/90, Tck C, Tck A, Tck R, K Tck/90, K Tck, Int/90, Itc, Hdr %, Hdrs W/90, Hdrs, Clr/90, Clear, Blk/90.
    4. *Physical & Possession*: Sprints/90, Hdrs L/90, Hdrs A, Poss Won/90, Poss Lost/90, Dist/90, Distance, Drb/90, Ch C/90, Aer A/90.
    5. *Pressing*: Pres C/90, Pres A/90, Pres C, Pres A.
    6. *Match Performance & Discipline*: Yel, Starts, Red, Mins, Av Rat, Mins/Gl, Apps, Fls, FA, Shutouts, CCC.
* **Penyebab Kegagalan**:
  1. Buffer `0x7660c870` bukan rekaman laga resmi musim kompetisi utama (kemungkinan data uji coba / turnamen cadangan / training form).
  2. Sub-pointer `+0x110` bukan tabel statistik kompetisi aktif La Liga / Liga Champions.
  3. Mengisi metrik dengan rumus estimasi rasio terbukti salah karena game menyimpan atau mengagregasi data dari engine pertandingan yang berbeda.
* **Status**: **DEPRECATED & DILARANG DIGUNAKAN KEMBALI**.


## [APPROACH #2] - Pemindaian Serialized Table Buffer di RAM (`0xc37a4000`: Skuad Real Madrid)

* **Tanggal Pelaksanaan**: 2026-10-31
* **Alamat Target**:
  - Buffer Region: `0xc37a4000` s.d. `0xc37a6500`
  - Slot Éder Militão: `0xc37a47ce` (102 bytes)
* **Metodologi**:
  1. Memindai seluruh heap memory `fm.exe` untuk mencari stream tabel skuad aktif yang memuat UID pasangan `[19273276, 19273276, 0x09]`.
  2. Menemukan buffer tabel skuad Real Madrid berisi 63 entitas (Lunin, Militão, Konaté, Rüdiger, Dumfries, Tchouaméni, Mendy, Bernardo Silva, Camavinga, Rodrygo, Mbappé, Courtois, Bellingham, Valverde, dll.).
  3. Membedah payload biner Éder Militão pada `+0x38` (panjang 46 byte) dan membandingkannya silang dengan Mbappé (`0xc37a4acf`), Bellingham (`0xc37a4ed5`), dan Courtois (`0xc37a4b1f`).
* **Hasil Ekstraksi**:
  - Ditemukan: UID (`19273276`), float xG/90 (`0.3027`), dan uint16 Average Rating (`7.69` pada Mbappé, `7.65` pada Bellingham, `7.57` pada Courtois).
  - Namun, sisa 101 metrik performa lanjutan (Tackles Won, Headers Won, Interceptions, Clearances, Sprints, Distance, Dribbles, Pass Completed, Crosses) **TIDAK ADA di dalam slot 46-byte ini**.
* **Evaluasi & Temuan Falsifikasi (FAILED)**:
  - **Hasil**: GAGAL untuk mendapatkan 118 kolom penuh.
  - **Penyebab**: Buffer ini hanya merupakan *Compact Summary Table* (tampilan ringkas skuad) yang dibuat FM24 ketika layar Real Madrid tidak menggunakan custom view 118 kolom. Tanpa custom view yang aktif untuk klub tersebut, engine UI game tidak mengalokasikan slot untuk 101 metrik lainnya di buffer ini.
* **Status**: **GAGAL & DILARANG DIGUNAKAN untuk ekstraksi 118 kolom mandiri**.

---

## [APPROACH #3] - Penelusuran Engine RTTI Class `ARCHIVED_MATCH_STATS` (VTable `0x145aaa970`)

* **Tanggal Pelaksanaan**: 2026-10-31
* **Alamat Target**:
  - VTable `.?AVARCHIVED_MATCH_STATS@@`: `0x145aaa970`
  - Object Instances: `0xc54147a0`, `0xc54148e0`, `0xc5414980`, `0xc5414cf0`
* **Metodologi**:
  1. Memindai RTTI MSVC C++ pada binary `fm.exe` untuk menemukan kelas domain penyimpan statistik pertandingan.
  2. Menemukan kelas `db::OBJECT_STORAGE<ARCHIVED_MATCH_STATS, int>` dengan VTable `0x145aaa970`.
  3. Menemukan 4 instance memori aktif dari kelas ini di heap RAM dan membedah layout struct-nya.
* **Hasil Ekstraksi**:
  - Struktur ini memuat statistik match event (shots, possession, fouls) untuk pertandingan yang baru saja selesai disimulasikan.
* **Evaluasi & Temuan Falsifikasi (FAILED)**:
  - **Hasil**: GAGAL.
  - **Penyebab**: `ARCHIVED_MATCH_STATS` adalah storage temporer level pertandingan (match-level) untuk 4 match terakhir, bukan akumulator agregat semusim liga per pemain untuk seluruh pemain di database.
* **Status**: **GAGAL & DILARANG DIGUNAKAN untuk statistik akumulasi musim**.

---

## [APPROACH #4] - Analisis Diferensial Snapshot RAM T1 vs T2 & Dekonstruksi Formula Per-90 (Borja Fernández)

* **Tanggal Pelaksanaan**: 2026-11-02
* **Subjek Uji**:
  - Pemain: **Borja Fernández (UID: 67199152)** - Europa FC (Gibraltar Football League)
  - `PersonBase`: `0xb6942250`
  - `PlayerDataBase`: `0xb6941fd8`
  - Sub-pointer `+0x110`: `0xb6a384b0`
  - Sub-pointer `+0x108`: `0xc5ff4508`
  - Sub-pointer `+0x3B8` (Career): `0xb3e49c00`
* **Dataset Pembuktian**:
  - `Borja1.html`: 118 kolom sebelum laga (T1 - Mins: 270, Gls: 4, Starts: 3, Shots: 11, ShT: 7, Pres A: 17, K Pas: 12, Cr A: 10)
  - `borja2.html`: 118 kolom setelah laga tuntas (T2 - Mins: 360, Gls: 5, Starts: 4, Shots: 19, ShT: 10, Pres A: 22, K Pas: 17, Cr A: 11)
  - `borja_differential_analysis_T1_vs_T2.json`: Analisis diferensial RAM delta vs HTML delta.

### 1. Falsifikasi Teori "118 Kolom Terpisah di RAM"
Melalui dekonstruksi komputasi terhadap 118 kolom pada `Borja1.html` dan `borja2.html`, dibuktikan secara matematis:
1. Game **TIDAK menyimpan 118 kolom floating-point terpisah** di dalam memori RAM.
2. Distribusi sebenarnya dari 118 kolom:
   - **30 Kolom**: Identitas & Biodata Pemain (UID, Nama, Umur, Posisi, Klub, Gaji, dll.).
   - **~35 Kolom**: **Raw Integer Event Counters** (Gls, Ast, Shots, ShT, K Pas, Pres A, Pres C, Ps C, Pas A, Cr A, Cr C, Tck C, Tck A, Itc, Hdrs, dll.).
   - **36 Kolom**: **Derived Per-90 Metrics** yang dihitung secara dinamis saat render:
     $$\text{Metric/90} = \frac{\text{Raw Event Count} \times 90}{\text{Minutes Played}}$$
     *Bukti Empiris*:
     - $\text{Gls/90} = \frac{4 \times 90}{270} = 1.33$ (T1) $\rightarrow \frac{5 \times 90}{360} = 1.25$ (T2) [100% Match]
     - $\text{Pres A/90} = \frac{17 \times 90}{270} = 5.67$ (T1) $\rightarrow \frac{22 \times 90}{360} = 5.50$ (T2) [100% Match]
     - $\text{K Ps/90} = \frac{12 \times 90}{270} = 4.00$ (T1) $\rightarrow \frac{17 \times 90}{360} = 4.25$ (T2) [100% Match]
     - $\text{ShT/90} = \frac{7 \times 90}{270} = 2.33$ (T1) $\rightarrow \frac{10 \times 90}{360} = 2.50$ (T2) [100% Match]
     - $\text{Crs A/90} = \frac{10 \times 90}{270} = 3.33$ (T1) $\rightarrow \frac{11 \times 90}{360} = 2.75$ (T2) [100% Match]
   - **7 Kolom**: **Derived Percentages** (Pas %, Shot %, Conv %, Tck R, Hdr %, dll.).
   - **5 Kolom**: Float Analitik Engine (xG, xA, xG-OP, Av Rat, Distance).

### 2. Penemuan Arsitektur Struct `PlayerDataBase + 0x110`
Buffer pada `PlayerDataBase + 0x110` (`0xb6a384b0`) terbukti merupakan **Master In-Season Competition Accumulator**:
* Terdiri dari array berantai dengan stride tetap **`0x78` byte (120 byte)** per record ajang kompetisi:
  - **Slot #0 (`+0x000` s.d. `+0x077`)**: **Liga Domestik Utama** (Gibraltar Football League).
  - **Slot #1 (`+0x078` s.d. `+0x0EF`)**: **Piala Domestik** (Rock Cup).
  - **Slot #2 (`+0x0F0` s.d. `+0x167`)**: **Kompetisi Kontinental** (UEFA Conference League Qualifiers / Challenge Cup).
  - **Slot #3 (`+0x168` s.d. `+0x1DF`)**: **All Competitions Aggregated Record**.

### 3. Peta Offset Terverifikasi dalam Struct 120-Byte (`0x78`)
Setiap record 120-byte menyimpan counter integer uint16 dengan layout identik:
* **`+0x00` & `+0x02`** (`uint16`): Total Gol (`Gls`)
* **`+0x04` & `+0x0C`** (`uint16`): Starts / Appearances (`Apps`)
* **`+0x06` & `+0x08`** (`uint16`): Pressures Attempted (`Pres A`)
* **`+0x0A` & `+0x0E`** (`uint16`): Menit Bermain Total Termasuk Stoppage (`Mins`)
* **`+0x36`, `+0x38`, `+0x3A`** (`uint16`): Key Passes (`K Pas` / `OP-KP`)
* **`+0x66`, `+0x6A`, `+0x74`** (`uint16`): Crosses Attempted (`Cr A`)

### 4. Struktur Terkait Lainnya
* **`+0x108`**: Menyimpan Season Career Header (Delimiter `0xFFFFFFFF`, Total Career Mins = 987, Apps = 11, Shots = 66) dan sliding window riwayat tanggal pertandingan (epoch SI Games 1955-01-01).
* **`+0x3B8 (Career)`**: VTable `0x145a50938` dengan stride **`0x0E0` byte (224 byte)** per musim riwayat karier, menghubungkan ke array log pertandingan berukuran 24 byte per laga.

### 5. Evaluasi & Falsifikasi Lintas Pemain (FAILED ON TOMMASO RAVAGLIOLI)
* **Tanggal Validasi Silang**: 2026-11-02
* **Hasil**: GAGAL. Saat dicoba pada **Tommaso Ravaglioli (UID: 2000184652)**, buffer `+0x110` (`0xb9668108`) memuat angka-angka (18, 21, 19, 24, 47) yang sama sekali tidak cocok dengan angka in-game sebenarnya.
* **Akar Masalah**: Kesalahan interpretasi (*cocoklogi*). Blok `+0x110` bukan tabel statistik performa resmi in-game yang universal. Memetakan offset dari sub-pointer lokal pemain tanpa melacak fungsi engine terbukti menghasilkan halusinasi.
* **Status**: **DEPRECATED UNTUK GENERALISASI STATS PEMAIN**.

---

## [APPROACH #5] - Rekonstruksi Hirarki Kelas RTTI MSVC & Enumerasi VTable Domain Statistik (Tahap 1)

* **Tanggal Pelaksanaan**: 2026-11-02
* **Alamat Target**:
  - Module: `fm.exe` (Image Base: `0x140000000`, PID: 11132)
  - RTTI TypeDescriptor Scan Range: `0x146200000` s.d. `0x146440000` (RVA `0x6200000` s.d. `0x6440000`)
* **Metodologi**:
  1. Memindai metadata MSVC RTTI asli yang dikompilasi ke dalam binary `fm.exe`.
  2. Mengekstrak 12.285 simbol kelas C++ bertanda prefix `.?AV`.
  3. Melakukan filtering kelas domain spesifik pengelola statistik pemain, riwayat karier, dan view panel UI.
* **Temuan Resmi Kelas Domain Engine SI Games (Hasil Tahap 1)**:
  1. **Core Stats Managers & Singletons**:
     - `.?AVPLAYER_STATS_MANAGER@@` (RVA: `0x6356cf0`)
     - `.?AV?$MANUAL_SINGLETON@VPLAYER_STATS_MANAGER@@@sicore@@` (RVA: `0x6356d20`)
     - `.?AVOFFICIAL_STATS_MANAGER@@` (RVA: `0x6356ef0`)
     - `.?AV?$MANUAL_SINGLETON@VOFFICIAL_STATS_MANAGER@@@sicore@@` (RVA: `0x6356f20`)
     - `.?AVBASE_PLAYER_STATS_MANAGER@@` (RVA: `0x6354d00`)
     - `.?AVMATCH_PLAYER_STATS@simatchshared@@` (RVA: `0x6318cc0`)
     - `.?AVGAME_MATCH_PLAYER_STATS@@` (RVA: `0x632da30`)
     - `.?AVCOMP_STATS@sicomps@@` (RVA: `0x63239e0`)
  2. **History & Record Tables**:
     - `.?AVPLAYING_HISTORY@db@@` (RVA: `0x631f050`)
     - `.?AV?$DATABASE_TABLE@VPLAYING_HISTORY@db@@@db@@` (RVA: `0x631dc00`)
     - `.?AVCOMP_HISTORY_RECORD@db@@` (RVA: `0x631ef10`)
     - `.?AVPERSON_RECORD_MANAGER@@` (RVA: `0x6342130`)
  3. **UI View Panels (Sumber Pengambilan Angka Layar)**:
     - `.?AVPLAYER_SEASON_STATS_PANEL@@` (RVA: `0x6278d20`)
     - `.?AVPLAYER_HISTORY_STATS_PANEL@@` (RVA: `0x6272520`)
     - `.?AVCOMPETITION_PLAYER_STATS_PANEL@@` (RVA: `0x6273330`)
     - `.?AVPLAYER_STATS_SUMMARY_PANEL@@` (RVA: `0x626ef10`)
     - `.?AVDATA_HUB_PLAYER_ANALYTICS_PANEL@@` (RVA: `0x627cee0`)
* **Status Tahap 1**: **COMPLETED & TERVERIFIKASI**.
* **Langkah Lanjutan**: Tahap 2 (Resolusi alamat VTable dari kelas target via `_RTTICompleteObjectLocator`).
---
