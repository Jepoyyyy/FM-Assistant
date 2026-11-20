# Audit Struktur Data Memori FM24 (Reverse Engineering Specification)

> **Dokumen Audit Teknis Resmi**: Pemetaan struktur data memori live `fm.exe` secara komprehensif tanpa pemotongan pointer, tanpa pembacaan `form.html`, dan tanpa estimasi blind-grep. Data diambil murni dari hasil penelusuran live RAM proses `fm.exe` (PID 12032).

---

## 1. Lingkungan Eksekusi & Target Memori

* **Nama Proses Target**: `fm.exe` (Football Manager 2024, 64-bit Windows PE32+)
* **Process ID (PID) Aktif**: `12032`
* **Module Base Address**: `0x140000000`
* **Versi & Build Game**: Football Manager 2024 v24.2.0 (Build ID: `0x1dda12`)
* **Global Table RVA**: `0x642cc70` (Virtual Address Absolut: `0x14642cc70`)
* **Hak Akses Win32**: `PROCESS_VM_READ | PROCESS_QUERY_INFORMATION` (Aman dari anti-cheat / zero-injection).
* **Metode Ekstraksi**: Pembacaan biner langsung via Win32 API (`OpenProcess`, `ReadProcessMemory`, `VirtualQueryEx`).

---

## 2. Mesin Kalender & Identifikasi Musim (*In-Game Date & Season Logic*)

### A. Tanggal In-Game Aktif di RAM
Berdasarkan pemindaian memori pada proses `fm.exe` aktif, tanggal kalender in-game resmi terverifikasi berada pada:
* **String Tanggal UI**: `"Mon, 26 Oct 2026"` (tervalidasi pada 14 blok memori heap, misal `0x322dc30`, `0x50f47625`, `0x92837910`).
* **Struktur Biner Tanggal (`DateStruct`)**:
  * Format internal engine: `[uint16 DayOfYear, uint16 Year]`
  * Ditemukan pada alamat: `0x6eece744`, `0x6eece75c`, `0x6ef71704`
  * Pola Byte Mentah: `2b 01 ea 07`
  * **Day of Year**: `299` (`0x012B` = Hari ke-299 dalam setahun, bertepatan persis dengan **26 Oktober**).
  * **Year**: `2026` (`0x07EA` = 2026).

### B. Formula Penentuan Musim Sepak Bola (*Season Identification Formula*)
Siklus kalender resmi kompetisi sepak bola Eropa (Ligue 1 Uber Eats, UEFA Champions League, Coupe de France) dimulai pada bulan **Juli/Agustus (Bulan 7/8)** dan berakhir pada bulan **Mei/Juni (Bulan 5/6)** tahun berikutnya.

Logika penentuan musim aktif dari memori:
$$\text{Musim Aktif} = \begin{cases} \text{Tahun} \ / \ (\text{Tahun} + 1) & \text{jika } \text{Bulan} \ge 7 \\ (\text{Tahun} - 1) \ / \ \text{Tahun} & \text{jika } \text{Bulan} \le 6 \end{cases}$$

* **Evaluasi**: Tanggal game saat ini adalah **26 Oktober 2026 (Bulan 10)**.
* Karena $\text{Bulan} \ge 7$, maka musim in-game yang sedang berjalan adalah **Musim 2026/2027**.
* Catatan performa musim lalu yang sudah tuntas terarsip adalah **Musim 2025/2026**.

---

## 3. Temuan Riset Inti: Lokasi Penyimpanan Rekam Performa (*Performance Records*)

> **Pertanyaan Audit**: *Apakah data performance record pemain (Apps, Goals, Assists, Minutes, Form) disimpan di dalam blok pemain atau blok lain?*

### Jawaban Pasti & Bukti Empiris:
**Data performance record pemain TIDAK DISIMPAN di dalam blok struct pemain `0x458` byte, melainkan disimpan di BLOK LAIN (External Heap Blocks) yang terpisah.**

#### Bukti Pengujian Biner:
1. Pemindaian biner menyeluruh terhadap seluruh 1.112 byte (`0x458`) struct pemain Nicolás Gauna (`0xb2311548`) membuktikan **TIDAK ADA SATUPUN** field yang menyimpan angka akumulasi pertandingan (2.776 menit, 45 penampilan, 18 gol, 3 assist, maupun rating 7.02).
2. **Arsitektur Penyimpanan Sebenarnya**:
   * **Form Rating 5 Laga Terakhir**: Dihubungkan melalui pointer internal pada offset **`+0x0F8`** menuju array terpisah berukuran **24 byte per match** (berisi riwayat rating individual seperti `8.39`, `7.84`, `6.33`, `6.32`, `6.19` beserta Match ID).
   * **Match History / Playing Data**: Dihubungkan melalui pointer internal pada offset **`+0x100`** menuju array terpisah berukuran **24 byte per match**.
   * **Akumulasi Rekam Musim & Rincian Kompetisi (Goals, Apps, Starts, Subs, Minutes)**: Disimpan dalam **Tabel Heap Dinamis Terpisah** yang mengaitkan pemain melalui UID ganda (`UID1 === UID2`) dan penanda Competition Tag (`0x17` = Liga Domestik, `0x50` = Piala Domestik, `0x57` = Kontinental/UCL, `0x5B` = Total Seluruh Kompetisi).

---

## 4. Daftar Lengkap Seluruh Pointer Internal pada Batasan Struct Pemain

Berikut adalah daftar seluruh 64-bit pointer yang ada di dalam batasan struct pemain (`0x458` byte), divalidasi silang pada 5 pemain live di RAM:

| Offset Byte (Start - End) | Offset Bit (Start - End) | Tipe Target Pointer | Target Memory / Target Struct | Deskripsi & Kegunaan |
|---|:---:|---|---|---|
| **`+0x0A0 - +0x0A7`** | 1280 - 1343 | Vtable Pointer | `0x1421d2880` (`fm.exe` code section) | Vtable utama kelas C++ `TFMPlayer` |
| **`+0x0C8 - +0x0CF`** | 1600 - 1663 | Vtable Pointer | `0x142190530` | Secondary Interface Vtable |
| **`+0x0D0 - +0x0D7`** | 1664 - 1727 | Heap Anchor Pointer | `0x145a4e93c` | Constant Memory Anchor Descriptor |
| **`+0x0E8 - +0x0EF`** | 1856 - 1919 | String Pointer | `[uint32 len][UTF-8 string]` | **Nama Lengkap Pemain** (misal: "Nicolás Gauna", "Aaron Ramsdale") |
| **`+0x0F0 - +0x0F7`** | 1920 - 1983 | Heap Object Pointer | Sub-objek status kondisi fisik | Pointer ke buffer tracking cedera / kelelahan |
| **`+0x0F8 - +0x0FF`** | 1984 - 2047 | Array Pointer | Array 24B per laga | **Array Rating Form 5 Laga Terakhir** (`8.39`, `7.84`, `6.33`, `6.32`, `6.19`) |
| **`+0x100 - +0x107`** | 2048 - 2111 | Array Pointer | Array 24B per laga | **Array Riwayat Pertandingan (Match History)** |
| **`+0x110 - +0x117`** | 2176 - 2239 | Struct Pointer | Vtable `0x145a6c858` (`Nation*`) | **Asosiasi Negara / Timnas** (menyimpan "Argentina", "ARG", caps, gol timnas) |
| **`+0x120 - +0x127`** | 2304 - 2367 | Heap Pointer | Dynamic Sub-object | Secondary Player Flags / Agent Info |
| **`+0x128 - +0x12F`** | 2368 - 2431 | Struct Pointer | Vtable `0x145a51998` (`City*`) | **Kota / Tempat Kelahiran** (misal: "Merlo (BA)", "Stoke-on-Trent") |
| **`+0x168 - +0x16F`** | 2880 - 2943 | Struct Pointer | Vtable `0x145667c88` (`Contract*`) | **Detail Kontrak Pemain** (gaji mingguan, klausul, tanggal join, tanggal habis) |
| **`+0x1D8 - +0x1DF`** | 3776 - 3839 | Struct Pointer | Vtable `0x145a51f38` (`Club*`) | **Klub Pemilik Pemain** (menunjuk ke struct Club, squad vector klub, reputasi) |
| **`+0x1E0 - +0x1E7`** | 3840 - 3903 | Struct Pointer | Vtable `0x145a50938` (`Career*`) | **Struktur Riwayat Karier Pemain** (timeline musim demi musim) |
| **`+0x210 - +0x217`** | 4224 - 4287 | Vtable Pointer | `0x1421d5470` | Secondary Class Type Descriptor |
| **`+0x318 - +0x31F`** | 6336 - 6399 | Heap Pointer | Squad Vector Link | Relasi keanggotaan skuad (Senior vs Reserve / U21) |
| **`+0x330 - +0x337`** | 65288 - 6591 | Struct Pointer | Vtable `0x145a50508` | Player Status / Morale / Happiness Record |
| **`+0x340 - +0x347`** | 6656 - 6719 | Struct Pointer | Vtable `0x145a78848` | Status Peminjaman (*Loan / Transfer Listing*) |

---

## 5. Pembedahan Struktur Player Struct Secara Menyeluruh (`+0x000` s.d. `+0x458`)

Tabel di bawah ini memetakan seluruh **1.112 byte (`0x458`)** dan **8.896 bit** struct pemain tanpa pemotongan. Kolom *Status* memisahkan secara tegas antara field yang **sudah terverifikasi 100% (*Ground Truth*)** dengan field yang **masih mentah (*Dirty Data*)** di mana nilai numerik/karakternya disajikan apa adanya tanpa rekayasa.

| Byte Range (Start - End) | Bit Range (Start - End) | Ukuran | Tipe Data | Raw Bytes (Hex) | Nilai Terurai / Sampel | Status Verifikasi | Keterangan / Deskripsi |
|---|:---:|:---:|:---:|:---:|:---:|---|---|
| `+0x000 s.d. +0x003` | `0 - 31` | 4 Byte | `uint32` | `75 00 00 00` | 117 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 117 |
| `+0x004 s.d. +0x007` | `32 - 63` | 4 Byte | `uint32` | `52 00 00 00` | 82 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 82 |
| `+0x008 s.d. +0x00b` | `64 - 95` | 4 Byte | `uint32` | `00 83 7c 00` | 8160000 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 8160000 |
| `+0x00C s.d. +0x00F` | `96 - 127` | 4 Byte | `uint32` | `23 01 00 00` | 291 | VERIFIKASI: Primary UID (FM Database ID) | Player UID: 291 |
| `+0x010 s.d. +0x013` | `128 - 159` | 4 Byte | `uint32` | `00 00 00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x014 s.d. +0x017` | `160 - 191` | 4 Byte | `uint32` | `03 32 e9 07` | 132723203 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 132723203 |
| `+0x018 s.d. +0x01b` | `192 - 223` | 4 Byte | `uint32` | `01 00 6c 07` | 124518401 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 124518401 |
| `+0x01c s.d. +0x01f` | `224 - 255` | 4 Byte | `uint32` | `10 27 e7 ff` | 4293338896 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 4293338896 |
| `+0x020 s.d. +0x023` | `256 - 287` | 4 Byte | `uint32` | `43 26 cc 18` | 416032323 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 416032323 |
| `+0x024 s.d. +0x027` | `288 - 319` | 4 Byte | `uint32` | `23 1e fb 11` | 301669923 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 301669923 |
| `+0x028 s.d. +0x029` | `320 - 335` | 2 Byte | `uint16` | `8f 00` | 143 | VERIFIKASI: Current Ability (CA) | CA: 143 (1-200) |
| `+0x02A s.d. +0x02B` | `336 - 351` | 2 Byte | `uint16` | `b0 00` | 176 | VERIFIKASI: Potential Ability (PA) | PA: 176 (1-200) |
| `+0x02c s.d. +0x02f` | `352 - 383` | 4 Byte | `uint32` | `03 00 00 00` | 3 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 3 |
| `+0x030` | `384 - 391` | 1 Byte | `uint8` | `01` | 1 (None) | VERIFIKASI: Posisi [GK] | Familiaritas posisi GK (skala 1-20) |
| `+0x031` | `392 - 399` | 1 Byte | `uint8` | `01` | 1 (None) | VERIFIKASI: Posisi [SW] | Familiaritas posisi SW (skala 1-20) |
| `+0x032` | `400 - 407` | 1 Byte | `uint8` | `01` | 1 (None) | VERIFIKASI: Posisi [DL] | Familiaritas posisi DL (skala 1-20) |
| `+0x033` | `408 - 415` | 1 Byte | `uint8` | `01` | 1 (None) | VERIFIKASI: Posisi [DC] | Familiaritas posisi DC (skala 1-20) |
| `+0x034` | `416 - 423` | 1 Byte | `uint8` | `01` | 1 (None) | VERIFIKASI: Posisi [DR] | Familiaritas posisi DR (skala 1-20) |
| `+0x035` | `424 - 431` | 1 Byte | `uint8` | `01` | 1 (None) | VERIFIKASI: Posisi [DM] | Familiaritas posisi DM (skala 1-20) |
| `+0x036` | `432 - 439` | 1 Byte | `uint8` | `01` | 1 (None) | VERIFIKASI: Posisi [ML] | Familiaritas posisi ML (skala 1-20) |
| `+0x037` | `440 - 447` | 1 Byte | `uint8` | `0c` | 12 (Competent) | VERIFIKASI: Posisi [MC] | Familiaritas posisi MC (skala 1-20) |
| `+0x038` | `448 - 455` | 1 Byte | `uint8` | `01` | 1 (None) | VERIFIKASI: Posisi [MR] | Familiaritas posisi MR (skala 1-20) |
| `+0x039` | `456 - 463` | 1 Byte | `uint8` | `01` | 1 (None) | VERIFIKASI: Posisi [AML] | Familiaritas posisi AML (skala 1-20) |
| `+0x03a` | `464 - 471` | 1 Byte | `uint8` | `01` | 1 (None) | VERIFIKASI: Posisi [AMC] | Familiaritas posisi AMC (skala 1-20) |
| `+0x03b` | `472 - 479` | 1 Byte | `uint8` | `10` | 16 (Accomplished) | VERIFIKASI: Posisi [AMR] | Familiaritas posisi AMR (skala 1-20) |
| `+0x03c` | `480 - 487` | 1 Byte | `uint8` | `14` | 20 (Natural) | VERIFIKASI: Posisi [STC] | Familiaritas posisi STC (skala 1-20) |
| `+0x03d` | `488 - 495` | 1 Byte | `uint8` | `01` | 1 (None) | VERIFIKASI: Posisi [WBL] | Familiaritas posisi WBL (skala 1-20) |
| `+0x03e` | `496 - 503` | 1 Byte | `uint8` | `01` | 1 (None) | VERIFIKASI: Posisi [WBR] | Familiaritas posisi WBR (skala 1-20) |
| `+0x03f s.d. +0x040` | `504 - 519` | 2 Byte | `uint16` | `35 41` | 16693 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 16693 |
| `+0x041` | `520 - 527` | 1 Byte | `uint8` | `42` | 66 -> Scale FM: 13 | VERIFIKASI: Atribut [Finishing] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x042` | `528 - 535` | 1 Byte | `uint8` | `42` | 66 -> Scale FM: 13 | VERIFIKASI: Atribut [Heading] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x043` | `536 - 543` | 1 Byte | `uint8` | `41` | 65 -> Scale FM: 13 | VERIFIKASI: Atribut [Long Shots] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x044` | `544 - 551` | 1 Byte | `uint8` | `23` | 35 -> Scale FM: 7 | VERIFIKASI: Atribut [Marking] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x045` | `552 - 559` | 1 Byte | `uint8` | `50` | 80 -> Scale FM: 16 | VERIFIKASI: Atribut [Off The Ball] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x046` | `560 - 567` | 1 Byte | `uint8` | `4f` | 79 -> Scale FM: 16 | VERIFIKASI: Atribut [Passing] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x047` | `568 - 575` | 1 Byte | `uint8` | `3b` | 59 -> Scale FM: 12 | VERIFIKASI: Atribut [Penalty Taking] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x048` | `576 - 583` | 1 Byte | `uint8` | `19` | 25 -> Scale FM: 5 | VERIFIKASI: Atribut [Tackling] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x049` | `584 - 591` | 1 Byte | `uint8` | `4d` | 77 -> Scale FM: 15 | VERIFIKASI: Atribut [Vision] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x04a` | `592 - 599` | 1 Byte | `uint8` | `05` | 5 -> Scale FM: 1 | VERIFIKASI: Atribut [Handling (GK)] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x04b` | `600 - 607` | 1 Byte | `uint8` | `0a` | 10 -> Scale FM: 2 | VERIFIKASI: Atribut [Aerial Reach (GK)] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x04c` | `608 - 615` | 1 Byte | `uint8` | `0a` | 10 -> Scale FM: 2 | VERIFIKASI: Atribut [Command Of Area (GK)] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x04d` | `616 - 623` | 1 Byte | `uint8` | `14` | 20 -> Scale FM: 4 | VERIFIKASI: Atribut [Communication (GK)] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x04e` | `624 - 631` | 1 Byte | `uint8` | `14` | 20 -> Scale FM: 4 | VERIFIKASI: Atribut [Kicking (GK)] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x04f` | `632 - 639` | 1 Byte | `uint8` | `0f` | 15 -> Scale FM: 3 | VERIFIKASI: Atribut [Throwing (GK)] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x050` | `640 - 647` | 1 Byte | `uint8` | `48` | 72 -> Scale FM: 14 | VERIFIKASI: Atribut [Anticipation] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x051` | `648 - 655` | 1 Byte | `uint8` | `50` | 80 -> Scale FM: 16 | VERIFIKASI: Atribut [Decisions] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x052` | `656 - 663` | 1 Byte | `uint8` | `05` | 5 -> Scale FM: 1 | VERIFIKASI: Atribut [One On Ones (GK)] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x053` | `664 - 671` | 1 Byte | `uint8` | `2d` | 45 -> Scale FM: 9 | VERIFIKASI: Atribut [Positioning] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x054` | `672 - 679` | 1 Byte | `uint8` | `05` | 5 -> Scale FM: 1 | VERIFIKASI: Atribut [Reflexes (GK)] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x055` | `680 - 687` | 1 Byte | `uint8` | `43` | 67 -> Scale FM: 13 | VERIFIKASI: Atribut [First Touch] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x056` | `688 - 695` | 1 Byte | `uint8` | `50` | 80 -> Scale FM: 16 | VERIFIKASI: Atribut [Technique] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x057` | `696 - 703` | 1 Byte | `uint8` | `4d` | 77 -> Scale FM: 15 | VERIFIKASI: Atribut [Left Foot] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x058` | `704 - 711` | 1 Byte | `uint8` | `64` | 100 -> Scale FM: 20 | VERIFIKASI: Atribut [Right Foot] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x059` | `712 - 719` | 1 Byte | `uint8` | `49` | 73 -> Scale FM: 15 | VERIFIKASI: Atribut [Flair] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x05a` | `720 - 727` | 1 Byte | `uint8` | `34` | 52 -> Scale FM: 10 | VERIFIKASI: Atribut [Corners] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x05b` | `728 - 735` | 1 Byte | `uint8` | `3e` | 62 -> Scale FM: 12 | VERIFIKASI: Atribut [Teamwork] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x05c` | `736 - 743` | 1 Byte | `uint8` | `35` | 53 -> Scale FM: 11 | VERIFIKASI: Atribut [Work Rate] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x05d` | `744 - 751` | 1 Byte | `uint8` | `0e` | 14 -> Scale FM: 3 | VERIFIKASI: Atribut [Long Throws] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x05e` | `752 - 759` | 1 Byte | `uint8` | `0a` | 10 -> Scale FM: 2 | VERIFIKASI: Atribut [Eccentricity (GK)] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x05f` | `760 - 767` | 1 Byte | `uint8` | `0f` | 15 -> Scale FM: 3 | VERIFIKASI: Atribut [Rushing Out (GK)] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x060` | `768 - 775` | 1 Byte | `uint8` | `0a` | 10 -> Scale FM: 2 | VERIFIKASI: Atribut [Tendency To Punch (GK)] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x061` | `776 - 783` | 1 Byte | `uint8` | `36` | 54 -> Scale FM: 11 | VERIFIKASI: Atribut [Natural Fitness] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x062` | `784 - 791` | 1 Byte | `uint8` | `3a` | 58 -> Scale FM: 12 | VERIFIKASI: Atribut [Free Kick Taking] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x063` | `792 - 799` | 1 Byte | `uint8` | `41` | 65 -> Scale FM: 13 | VERIFIKASI: Atribut [Strength] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x064` | `800 - 807` | 1 Byte | `uint8` | `3d` | 61 -> Scale FM: 12 | VERIFIKASI: Atribut [Stamina] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x065` | `808 - 815` | 1 Byte | `uint8` | `43` | 67 -> Scale FM: 13 | VERIFIKASI: Atribut [Pace] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x066` | `816 - 823` | 1 Byte | `uint8` | `3f` | 63 -> Scale FM: 13 | VERIFIKASI: Atribut [Jumping Reach] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x067` | `824 - 831` | 1 Byte | `uint8` | `1b` | 27 -> Scale FM: 5 | VERIFIKASI: Atribut [Leadership] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x068` | `832 - 839` | 1 Byte | `uint8` | `19` | 25 -> Scale FM: 5 | VERIFIKASI: Atribut [Dirtiness / Hidden] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x069` | `840 - 847` | 1 Byte | `uint8` | `4d` | 77 -> Scale FM: 15 | VERIFIKASI: Atribut [Agility] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x06a` | `848 - 855` | 1 Byte | `uint8` | `32` | 50 -> Scale FM: 10 | VERIFIKASI: Atribut [Bravery] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x06b` | `856 - 863` | 1 Byte | `uint8` | `3c` | 60 -> Scale FM: 12 | VERIFIKASI: Atribut [Balance] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x06c` | `864 - 871` | 1 Byte | `uint8` | `2d` | 45 -> Scale FM: 9 | VERIFIKASI: Atribut [Aggression] | Raw 1-100 / 5 -> 1-20 FM |
| `+0x06d s.d. +0x06e` | `872 - 887` | 2 Byte | `uint16` | `4d 55` | 21837 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 21837 |
| `+0x06f s.d. +0x070` | `888 - 903` | 2 Byte | `uint16` | `0a 37` | 14090 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 14090 |
| `+0x071 s.d. +0x072` | `904 - 919` | 2 Byte | `uint16` | `3f 4b` | 19263 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 19263 |
| `+0x073 s.d. +0x074` | `920 - 935` | 2 Byte | `uint16` | `45 34` | 13381 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 13381 |
| `+0x075 s.d. +0x076` | `936 - 951` | 2 Byte | `uint16` | `0c 02` | 524 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 524 |
| `+0x077 s.d. +0x078` | `952 - 967` | 2 Byte | `uint16` | `02 02` | 514 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 514 |
| `+0x079 s.d. +0x07a` | `968 - 983` | 2 Byte | `uint16` | `02 02` | 514 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 514 |
| `+0x07b s.d. +0x07c` | `984 - 999` | 2 Byte | `uint16` | `02 02` | 514 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 514 |
| `+0x07d s.d. +0x07e` | `1000 - 1015` | 2 Byte | `uint16` | `00 02` | 512 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 512 |
| `+0x07f s.d. +0x080` | `1016 - 1031` | 2 Byte | `uint16` | `01 01` | 257 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 257 |
| `+0x081 s.d. +0x082` | `1032 - 1047` | 2 Byte | `uint16` | `03 00` | 3 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 3 |
| `+0x083 s.d. +0x084` | `1048 - 1063` | 2 Byte | `uint16` | `00 ff` | 65280 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65280 |
| `+0x085 s.d. +0x086` | `1064 - 1079` | 2 Byte | `uint16` | `8f b0` | 45199 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 45199 |
| `+0x087 s.d. +0x088` | `1080 - 1095` | 2 Byte | `uint16` | `13 07` | 1811 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1811 |
| `+0x089 s.d. +0x08a` | `1096 - 1111` | 2 Byte | `uint16` | `0c ff` | 65292 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65292 |
| `+0x08b s.d. +0x08c` | `1112 - 1127` | 2 Byte | `uint16` | `05 92` | 37381 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 37381 |
| `+0x08d s.d. +0x08e` | `1128 - 1143` | 2 Byte | `uint16` | `b9 00` | 185 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 185 |
| `+0x08f s.d. +0x090` | `1144 - 1159` | 2 Byte | `uint16` | `0a 18` | 6154 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 6154 |
| `+0x091 s.d. +0x092` | `1160 - 1175` | 2 Byte | `uint16` | `0a 11` | 4362 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 4362 |
| `+0x093 s.d. +0x094` | `1176 - 1191` | 2 Byte | `uint16` | `14 00` | 20 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 20 |
| `+0x095 s.d. +0x096` | `1192 - 1207` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x097 s.d. +0x098` | `1208 - 1223` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x099 s.d. +0x09a` | `1224 - 1239` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x09b s.d. +0x09c` | `1240 - 1255` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x09d s.d. +0x09e` | `1256 - 1271` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x09f s.d. +0x0a0` | `1272 - 1287` | 2 Byte | `uint16` | `00 78` | 30720 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 30720 |
| `+0x0a1 s.d. +0x0a2` | `1288 - 1303` | 2 Byte | `uint16` | `ee a4` | 42222 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 42222 |
| `+0x0a3 s.d. +0x0a4` | `1304 - 1319` | 2 Byte | `uint16` | `45 01` | 325 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 325 |
| `+0x0a5 s.d. +0x0a6` | `1320 - 1335` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0a7 s.d. +0x0a8` | `1336 - 1351` | 2 Byte | `uint16` | `00 3d` | 15616 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 15616 |
| `+0x0a9 s.d. +0x0aa` | `1352 - 1367` | 2 Byte | `uint16` | `b9 02` | 697 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 697 |
| `+0x0ab s.d. +0x0ac` | `1368 - 1383` | 2 Byte | `uint16` | `00 d8` | 55296 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 55296 |
| `+0x0ad s.d. +0x0ae` | `1384 - 1399` | 2 Byte | `uint16` | `98 56` | 22168 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 22168 |
| `+0x0af s.d. +0x0b0` | `1400 - 1415` | 2 Byte | `uint16` | `77 d8` | 55415 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 55415 |
| `+0x0b1 s.d. +0x0b2` | `1416 - 1431` | 2 Byte | `uint16` | `98 56` | 22168 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 22168 |
| `+0x0b3 s.d. +0x0b4` | `1432 - 1447` | 2 Byte | `uint16` | `77 00` | 119 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 119 |
| `+0x0b5 s.d. +0x0b6` | `1448 - 1463` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0b7 s.d. +0x0b8` | `1464 - 1479` | 2 Byte | `uint16` | `00 08` | 2048 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 2048 |
| `+0x0b9 s.d. +0x0ba` | `1480 - 1495` | 2 Byte | `uint16` | `02 40` | 16386 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 16386 |
| `+0x0bb s.d. +0x0bc` | `1496 - 1511` | 2 Byte | `uint16` | `38 04` | 1080 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1080 |
| `+0x0bd s.d. +0x0be` | `1512 - 1527` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0bf s.d. +0x0c0` | `1528 - 1543` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0c1 s.d. +0x0c2` | `1544 - 1559` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0c3 s.d. +0x0c4` | `1560 - 1575` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0c5 s.d. +0x0c6` | `1576 - 1591` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0c7 s.d. +0x0c8` | `1592 - 1607` | 2 Byte | `uint16` | `00 28` | 10240 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 10240 |
| `+0x0c9 s.d. +0x0ca` | `1608 - 1623` | 2 Byte | `uint16` | `ee a4` | 42222 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 42222 |
| `+0x0cb s.d. +0x0cc` | `1624 - 1639` | 2 Byte | `uint16` | `45 01` | 325 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 325 |
| `+0x0cd s.d. +0x0ce` | `1640 - 1655` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0cf s.d. +0x0d0` | `1656 - 1671` | 2 Byte | `uint16` | `00 3c` | 15360 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 15360 |
| `+0x0d1 s.d. +0x0d2` | `1672 - 1687` | 2 Byte | `uint16` | `e9 a4` | 42217 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 42217 |
| `+0x0d3 s.d. +0x0d4` | `1688 - 1703` | 2 Byte | `uint16` | `45 01` | 325 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 325 |
| `+0x0d5 s.d. +0x0d6` | `1704 - 1719` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0d7 s.d. +0x0d8` | `1720 - 1735` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0d9 s.d. +0x0da` | `1736 - 1751` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0db s.d. +0x0dc` | `1752 - 1767` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0dd s.d. +0x0de` | `1768 - 1783` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0df s.d. +0x0e0` | `1784 - 1799` | 2 Byte | `uint16` | `00 76` | 30208 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 30208 |
| `+0x0e1 s.d. +0x0e2` | `1800 - 1815` | 2 Byte | `uint16` | `00 e8` | 59392 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 59392 |
| `+0x0e3 s.d. +0x0e4` | `1816 - 1831` | 2 Byte | `uint16` | `07 c7` | 50951 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 50951 |
| `+0x0e5 s.d. +0x0e6` | `1832 - 1847` | 2 Byte | `uint16` | `00 d6` | 54784 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 54784 |
| `+0x0e7 s.d. +0x0e8` | `1848 - 1863` | 2 Byte | `uint16` | `07 00` | 7 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 7 |
| `+0x0e9 s.d. +0x0ea` | `1864 - 1879` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0eb s.d. +0x0ec` | `1880 - 1895` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0ed s.d. +0x0ee` | `1896 - 1911` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0ef s.d. +0x0f0` | `1912 - 1927` | 2 Byte | `uint16` | `00 60` | 24576 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 24576 |
| `+0x0f1 s.d. +0x0f2` | `1928 - 1943` | 2 Byte | `uint16` | `d1 3a` | 15057 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 15057 |
| `+0x0f3 s.d. +0x0f4` | `1944 - 1959` | 2 Byte | `uint16` | `c6 00` | 198 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 198 |
| `+0x0f5 s.d. +0x0f6` | `1960 - 1975` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0f7 s.d. +0x0f8` | `1976 - 1991` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0f9 s.d. +0x0fa` | `1992 - 2007` | 2 Byte | `uint16` | `e0 ed` | 60896 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 60896 |
| `+0x0fb s.d. +0x0fc` | `2008 - 2023` | 2 Byte | `uint16` | `a2 00` | 162 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 162 |
| `+0x0fd s.d. +0x0fe` | `2024 - 2039` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x0ff s.d. +0x100` | `2040 - 2055` | 2 Byte | `uint16` | `00 98` | 38912 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 38912 |
| `+0x101 s.d. +0x102` | `2056 - 2071` | 2 Byte | `uint16` | `18 88` | 34840 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 34840 |
| `+0x103 s.d. +0x104` | `2072 - 2087` | 2 Byte | `uint16` | `a3 00` | 163 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 163 |
| `+0x105 s.d. +0x106` | `2088 - 2103` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x107 s.d. +0x108` | `2104 - 2119` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x109 s.d. +0x10a` | `2120 - 2135` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x10b s.d. +0x10c` | `2136 - 2151` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x10d s.d. +0x10e` | `2152 - 2167` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x10f s.d. +0x110` | `2168 - 2183` | 2 Byte | `uint16` | `00 f8` | 63488 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 63488 |
| `+0x111 s.d. +0x112` | `2184 - 2199` | 2 Byte | `uint16` | `ed 5b` | 23533 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 23533 |
| `+0x113 s.d. +0x114` | `2200 - 2215` | 2 Byte | `uint16` | `a2 00` | 162 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 162 |
| `+0x115 s.d. +0x116` | `2216 - 2231` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x117 s.d. +0x118` | `2232 - 2247` | 2 Byte | `uint16` | `00 06` | 1536 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1536 |
| `+0x119 s.d. +0x11a` | `2248 - 2263` | 2 Byte | `uint16` | `10 07` | 1808 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1808 |
| `+0x11b s.d. +0x11c` | `2264 - 2279` | 2 Byte | `uint16` | `0f 0d` | 3343 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 3343 |
| `+0x11d s.d. +0x11e` | `2280 - 2295` | 2 Byte | `uint16` | `07 05` | 1287 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1287 |
| `+0x11f s.d. +0x120` | `2296 - 2311` | 2 Byte | `uint16` | `11 80` | 32785 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 32785 |
| `+0x121 s.d. +0x122` | `2312 - 2327` | 2 Byte | `uint16` | `99 f1` | 61849 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 61849 |
| `+0x123 s.d. +0x124` | `2328 - 2343` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x125 s.d. +0x126` | `2344 - 2359` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x127 s.d. +0x128` | `2360 - 2375` | 2 Byte | `uint16` | `00 38` | 14336 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 14336 |
| `+0x129 s.d. +0x12a` | `2376 - 2391` | 2 Byte | `uint16` | `ce 81` | 33230 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 33230 |
| `+0x12b s.d. +0x12c` | `2392 - 2407` | 2 Byte | `uint16` | `91 00` | 145 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 145 |
| `+0x12d s.d. +0x12e` | `2408 - 2423` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x12f s.d. +0x130` | `2424 - 2439` | 2 Byte | `uint16` | `00 ff` | 65280 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65280 |
| `+0x131 s.d. +0x132` | `2440 - 2455` | 2 Byte | `uint16` | `01 10` | 4097 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 4097 |
| `+0x133 s.d. +0x134` | `2456 - 2471` | 2 Byte | `uint16` | `01 ff` | 65281 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65281 |
| `+0x135 s.d. +0x136` | `2472 - 2487` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x137 s.d. +0x138` | `2488 - 2503` | 2 Byte | `uint16` | `00 70` | 28672 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 28672 |
| `+0x139 s.d. +0x13a` | `2504 - 2519` | 2 Byte | `uint16` | `f9 f7` | 63481 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 63481 |
| `+0x13b s.d. +0x13c` | `2520 - 2535` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x13d s.d. +0x13e` | `2536 - 2551` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x13f s.d. +0x140` | `2552 - 2567` | 2 Byte | `uint16` | `00 7c` | 31744 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 31744 |
| `+0x141 s.d. +0x142` | `2568 - 2583` | 2 Byte | `uint16` | `f9 f7` | 63481 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 63481 |
| `+0x143 s.d. +0x144` | `2584 - 2599` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x145 s.d. +0x146` | `2600 - 2615` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x147 s.d. +0x148` | `2616 - 2631` | 2 Byte | `uint16` | `00 7c` | 31744 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 31744 |
| `+0x149 s.d. +0x14a` | `2632 - 2647` | 2 Byte | `uint16` | `f9 f7` | 63481 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 63481 |
| `+0x14b s.d. +0x14c` | `2648 - 2663` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x14d s.d. +0x14e` | `2664 - 2679` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x14f s.d. +0x150` | `2680 - 2695` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x151 s.d. +0x152` | `2696 - 2711` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x153 s.d. +0x154` | `2712 - 2727` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x155 s.d. +0x156` | `2728 - 2743` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x157 s.d. +0x158` | `2744 - 2759` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x159 s.d. +0x15a` | `2760 - 2775` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x15b s.d. +0x15c` | `2776 - 2791` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x15d s.d. +0x15e` | `2792 - 2807` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x15f s.d. +0x160` | `2808 - 2823` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x161 s.d. +0x162` | `2824 - 2839` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x163 s.d. +0x164` | `2840 - 2855` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x165 s.d. +0x166` | `2856 - 2871` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x167 s.d. +0x168` | `2872 - 2887` | 2 Byte | `uint16` | `00 18` | 6144 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 6144 |
| `+0x169 s.d. +0x16a` | `2888 - 2903` | 2 Byte | `uint16` | `89 f5` | 62857 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 62857 |
| `+0x16b s.d. +0x16c` | `2904 - 2919` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x16d s.d. +0x16e` | `2920 - 2935` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x16f s.d. +0x170` | `2936 - 2951` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x171 s.d. +0x172` | `2952 - 2967` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x173 s.d. +0x174` | `2968 - 2983` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x175 s.d. +0x176` | `2984 - 2999` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x177 s.d. +0x178` | `3000 - 3015` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x179 s.d. +0x17a` | `3016 - 3031` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x17b s.d. +0x17c` | `3032 - 3047` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x17d s.d. +0x17e` | `3048 - 3063` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x17f s.d. +0x180` | `3064 - 3079` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x181 s.d. +0x182` | `3080 - 3095` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x183 s.d. +0x184` | `3096 - 3111` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x185 s.d. +0x186` | `3112 - 3127` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x187 s.d. +0x188` | `3128 - 3143` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x189 s.d. +0x18a` | `3144 - 3159` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x18b s.d. +0x18c` | `3160 - 3175` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x18d s.d. +0x18e` | `3176 - 3191` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x18f s.d. +0x190` | `3192 - 3207` | 2 Byte | `uint16` | `00 02` | 512 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 512 |
| `+0x191 s.d. +0x192` | `3208 - 3223` | 2 Byte | `uint16` | `04 00` | 4 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 4 |
| `+0x193 s.d. +0x194` | `3224 - 3239` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x195 s.d. +0x196` | `3240 - 3255` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x197 s.d. +0x198` | `3256 - 3271` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x199 s.d. +0x19a` | `3272 - 3287` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x19b s.d. +0x19c` | `3288 - 3303` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x19d s.d. +0x19e` | `3304 - 3319` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x19f s.d. +0x1a0` | `3320 - 3335` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x1a1 s.d. +0x1a2` | `3336 - 3351` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x1a3 s.d. +0x1a4` | `3352 - 3367` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x1a5 s.d. +0x1a6` | `3368 - 3383` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x1a7 s.d. +0x1a8` | `3384 - 3399` | 2 Byte | `uint16` | `00 e0` | 57344 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 57344 |
| `+0x1a9 s.d. +0x1aa` | `3400 - 3415` | 2 Byte | `uint16` | `30 b8` | 47152 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 47152 |
| `+0x1ab s.d. +0x1ac` | `3416 - 3431` | 2 Byte | `uint16` | `c6 00` | 198 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 198 |
| `+0x1ad s.d. +0x1ae` | `3432 - 3447` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x1af s.d. +0x1b0` | `3448 - 3463` | 2 Byte | `uint16` | `00 91` | 37120 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 37120 |
| `+0x1b1 s.d. +0x1b2` | `3464 - 3479` | 2 Byte | `uint16` | `e4 00` | 228 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 228 |
| `+0x1b3 s.d. +0x1b4` | `3480 - 3495` | 2 Byte | `uint16` | `00 ff` | 65280 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65280 |
| `+0x1b5 s.d. +0x1b6` | `3496 - 3511` | 2 Byte | `uint16` | `ff ff` | 65535 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65535 |
| `+0x1b7 s.d. +0x1b8` | `3512 - 3527` | 2 Byte | `uint16` | `ff ff` | 65535 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65535 |
| `+0x1b9 s.d. +0x1ba` | `3528 - 3543` | 2 Byte | `uint16` | `ff ff` | 65535 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65535 |
| `+0x1bb s.d. +0x1bc` | `3544 - 3559` | 2 Byte | `uint16` | `ff f8` | 63743 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 63743 |
| `+0x1bd s.d. +0x1be` | `3560 - 3575` | 2 Byte | `uint16` | `b7 00` | 183 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 183 |
| `+0x1bf s.d. +0x1c0` | `3576 - 3591` | 2 Byte | `uint16` | `00 80` | 32768 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 32768 |
| `+0x1c1 s.d. +0x1c2` | `3592 - 3607` | 2 Byte | `uint16` | `f9 f7` | 63481 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 63481 |
| `+0x1c3 s.d. +0x1c4` | `3608 - 3623` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x1c5 s.d. +0x1c6` | `3624 - 3639` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x1c7 s.d. +0x1c8` | `3640 - 3655` | 2 Byte | `uint16` | `00 90` | 36864 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 36864 |
| `+0x1c9 s.d. +0x1ca` | `3656 - 3671` | 2 Byte | `uint16` | `f9 f7` | 63481 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 63481 |
| `+0x1cb s.d. +0x1cc` | `3672 - 3687` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x1cd s.d. +0x1ce` | `3688 - 3703` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x1cf s.d. +0x1d0` | `3704 - 3719` | 2 Byte | `uint16` | `00 90` | 36864 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 36864 |
| `+0x1d1 s.d. +0x1d2` | `3720 - 3735` | 2 Byte | `uint16` | `f9 f7` | 63481 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 63481 |
| `+0x1d3 s.d. +0x1d4` | `3736 - 3751` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x1d5 s.d. +0x1d6` | `3752 - 3767` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x1d7 s.d. +0x1d8` | `3768 - 3783` | 2 Byte | `uint16` | `00 90` | 36864 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 36864 |
| `+0x1d9 s.d. +0x1da` | `3784 - 3799` | 2 Byte | `uint16` | `78 0b` | 2936 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 2936 |
| `+0x1db s.d. +0x1dc` | `3800 - 3815` | 2 Byte | `uint16` | `7e 00` | 126 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 126 |
| `+0x1dd s.d. +0x1de` | `3816 - 3831` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x1df s.d. +0x1e0` | `3832 - 3847` | 2 Byte | `uint16` | `00 50` | 20480 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 20480 |
| `+0x1e1 s.d. +0x1e2` | `3848 - 3863` | 2 Byte | `uint16` | `47 20` | 8263 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 8263 |
| `+0x1e3 s.d. +0x1e4` | `3864 - 3879` | 2 Byte | `uint16` | `ac 00` | 172 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 172 |
| `+0x1e5 s.d. +0x1e6` | `3880 - 3895` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x1e7 s.d. +0x1e8` | `3896 - 3911` | 2 Byte | `uint16` | `00 01` | 256 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 256 |
| `+0x1e9 s.d. +0x1ea` | `3912 - 3927` | 2 Byte | `uint16` | `00 6c` | 27648 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 27648 |
| `+0x1eb s.d. +0x1ec` | `3928 - 3943` | 2 Byte | `uint16` | `07 03` | 775 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 775 |
| `+0x1ed s.d. +0x1ee` | `3944 - 3959` | 2 Byte | `uint16` | `32 e9` | 59698 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 59698 |
| `+0x1ef s.d. +0x1f0` | `3960 - 3975` | 2 Byte | `uint16` | `07 b5` | 46343 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 46343 |
| `+0x1f1 s.d. +0x1f2` | `3976 - 3991` | 2 Byte | `uint16` | `90 e9` | 59792 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 59792 |
| `+0x1f3 s.d. +0x1f4` | `3992 - 4007` | 2 Byte | `uint16` | `07 01` | 263 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 263 |
| `+0x1f5 s.d. +0x1f6` | `4008 - 4023` | 2 Byte | `uint16` | `00 6c` | 27648 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 27648 |
| `+0x1f7 s.d. +0x1f8` | `4024 - 4039` | 2 Byte | `uint16` | `07 01` | 263 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 263 |
| `+0x1f9 s.d. +0x1fa` | `4040 - 4055` | 2 Byte | `uint16` | `00 6c` | 27648 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 27648 |
| `+0x1fb s.d. +0x1fc` | `4056 - 4071` | 2 Byte | `uint16` | `07 8f` | 36615 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 36615 |
| `+0x1fd s.d. +0x1fe` | `4072 - 4087` | 2 Byte | `uint16` | `1a e8` | 59418 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 59418 |
| `+0x1ff s.d. +0x200` | `4088 - 4103` | 2 Byte | `uint16` | `07 00` | 7 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 7 |
| `+0x201 s.d. +0x202` | `4104 - 4119` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x203 s.d. +0x204` | `4120 - 4135` | 2 Byte | `uint16` | `c0 02` | 704 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 704 |
| `+0x205 s.d. +0x206` | `4136 - 4151` | 2 Byte | `uint16` | `00 02` | 512 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 512 |
| `+0x207 s.d. +0x208` | `4152 - 4167` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x209 s.d. +0x20a` | `4168 - 4183` | 2 Byte | `uint16` | `0a 00` | 10 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 10 |
| `+0x20b s.d. +0x20c` | `4184 - 4199` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x20d s.d. +0x20e` | `4200 - 4215` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x20f s.d. +0x210` | `4216 - 4231` | 2 Byte | `uint16` | `00 58` | 22528 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 22528 |
| `+0x211 s.d. +0x212` | `4232 - 4247` | 2 Byte | `uint16` | `e9 a4` | 42217 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 42217 |
| `+0x213 s.d. +0x214` | `4248 - 4263` | 2 Byte | `uint16` | `45 01` | 325 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 325 |
| `+0x215 s.d. +0x216` | `4264 - 4279` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x217 s.d. +0x218` | `4280 - 4295` | 2 Byte | `uint16` | `00 44` | 17408 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 17408 |
| `+0x219 s.d. +0x21a` | `4296 - 4311` | 2 Byte | `uint16` | `e9 a4` | 42217 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 42217 |
| `+0x21b s.d. +0x21c` | `4312 - 4327` | 2 Byte | `uint16` | `45 01` | 325 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 325 |
| `+0x21d s.d. +0x21e` | `4328 - 4343` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x21f s.d. +0x220` | `4344 - 4359` | 2 Byte | `uint16` | `00 b0` | 45056 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 45056 |
| `+0x221 s.d. +0x222` | `4360 - 4375` | 2 Byte | `uint16` | `f9 f7` | 63481 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 63481 |
| `+0x223 s.d. +0x224` | `4376 - 4391` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x225 s.d. +0x226` | `4392 - 4407` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x227 s.d. +0x228` | `4408 - 4423` | 2 Byte | `uint16` | `00 c0` | 49152 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 49152 |
| `+0x229 s.d. +0x22a` | `4424 - 4439` | 2 Byte | `uint16` | `f9 f7` | 63481 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 63481 |
| `+0x22b s.d. +0x22c` | `4440 - 4455` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x22d s.d. +0x22e` | `4456 - 4471` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x22f s.d. +0x230` | `4472 - 4487` | 2 Byte | `uint16` | `00 c0` | 49152 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 49152 |
| `+0x231 s.d. +0x232` | `4488 - 4503` | 2 Byte | `uint16` | `f9 f7` | 63481 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 63481 |
| `+0x233 s.d. +0x234` | `4504 - 4519` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x235 s.d. +0x236` | `4520 - 4535` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x237 s.d. +0x238` | `4536 - 4551` | 2 Byte | `uint16` | `00 18` | 6144 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 6144 |
| `+0x239 s.d. +0x23a` | `4552 - 4567` | 2 Byte | `uint16` | `21 64` | 25633 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 25633 |
| `+0x23b s.d. +0x23c` | `4568 - 4583` | 2 Byte | `uint16` | `16 21` | 8470 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 8470 |
| `+0x23d s.d. +0x23e` | `4584 - 4599` | 2 Byte | `uint16` | `64 18` | 6244 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 6244 |
| `+0x23f s.d. +0x240` | `4600 - 4615` | 2 Byte | `uint16` | `21 64` | 25633 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 25633 |
| `+0x241 s.d. +0x242` | `4616 - 4631` | 2 Byte | `uint16` | `1f 21` | 8479 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 8479 |
| `+0x243 s.d. +0x244` | `4632 - 4647` | 2 Byte | `uint16` | `64 21` | 8548 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 8548 |
| `+0x245 s.d. +0x246` | `4648 - 4663` | 2 Byte | `uint16` | `21 64` | 25633 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 25633 |
| `+0x247 s.d. +0x248` | `4664 - 4679` | 2 Byte | `uint16` | `26 21` | 8486 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 8486 |
| `+0x249 s.d. +0x24a` | `4680 - 4695` | 2 Byte | `uint16` | `64 2b` | 11108 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 11108 |
| `+0x24b s.d. +0x24c` | `4696 - 4711` | 2 Byte | `uint16` | `61 64` | 25697 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 25697 |
| `+0x24d s.d. +0x24e` | `4712 - 4727` | 2 Byte | `uint16` | `38 61` | 24888 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 24888 |
| `+0x24f s.d. +0x250` | `4728 - 4743` | 2 Byte | `uint16` | `64 39` | 14692 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 14692 |
| `+0x251 s.d. +0x252` | `4744 - 4759` | 2 Byte | `uint16` | `61 64` | 25697 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 25697 |
| `+0x253 s.d. +0x254` | `4760 - 4775` | 2 Byte | `uint16` | `3b 21` | 8507 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 8507 |
| `+0x255 s.d. +0x256` | `4776 - 4791` | 2 Byte | `uint16` | `00 44` | 17408 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 17408 |
| `+0x257 s.d. +0x258` | `4792 - 4807` | 2 Byte | `uint16` | `21 64` | 25633 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 25633 |
| `+0x259 s.d. +0x25a` | `4808 - 4823` | 2 Byte | `uint16` | `47 60` | 24647 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 24647 |
| `+0x25b s.d. +0x25c` | `4824 - 4839` | 2 Byte | `uint16` | `00 57` | 22272 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 22272 |
| `+0x25d s.d. +0x25e` | `4840 - 4855` | 2 Byte | `uint16` | `60 00` | 96 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 96 |
| `+0x25f s.d. +0x260` | `4856 - 4871` | 2 Byte | `uint16` | `59 21` | 8537 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 8537 |
| `+0x261 s.d. +0x262` | `4872 - 4887` | 2 Byte | `uint16` | `64 8e` | 36452 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 36452 |
| `+0x263 s.d. +0x264` | `4888 - 4903` | 2 Byte | `uint16` | `21 40` | 16417 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 16417 |
| `+0x265 s.d. +0x266` | `4904 - 4919` | 2 Byte | `uint16` | `91 60` | 24721 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 24721 |
| `+0x267 s.d. +0x268` | `4920 - 4935` | 2 Byte | `uint16` | `00 95` | 38144 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 38144 |
| `+0x269 s.d. +0x26a` | `4936 - 4951` | 2 Byte | `uint16` | `21 64` | 25633 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 25633 |
| `+0x26b s.d. +0x26c` | `4952 - 4967` | 2 Byte | `uint16` | `9a 21` | 8602 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 8602 |
| `+0x26d s.d. +0x26e` | `4968 - 4983` | 2 Byte | `uint16` | `64 9f` | 40804 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 40804 |
| `+0x26f s.d. +0x270` | `4984 - 4999` | 2 Byte | `uint16` | `21 64` | 25633 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 25633 |
| `+0x271 s.d. +0x272` | `5000 - 5015` | 2 Byte | `uint16` | `a3 60` | 24739 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 24739 |
| `+0x273 s.d. +0x274` | `5016 - 5031` | 2 Byte | `uint16` | `64 ba` | 47716 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 47716 |
| `+0x275 s.d. +0x276` | `5032 - 5047` | 2 Byte | `uint16` | `60 00` | 96 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 96 |
| `+0x277 s.d. +0x278` | `5048 - 5063` | 2 Byte | `uint16` | `bc 21` | 8636 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 8636 |
| `+0x279 s.d. +0x27a` | `5064 - 5079` | 2 Byte | `uint16` | `00 bd` | 48384 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 48384 |
| `+0x27b s.d. +0x27c` | `5080 - 5095` | 2 Byte | `uint16` | `21 00` | 33 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 33 |
| `+0x27d s.d. +0x27e` | `5096 - 5111` | 2 Byte | `uint16` | `bf 60` | 24767 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 24767 |
| `+0x27f s.d. +0x280` | `5112 - 5127` | 2 Byte | `uint16` | `00 c8` | 51200 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 51200 |
| `+0x281 s.d. +0x282` | `5128 - 5143` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x283 s.d. +0x284` | `5144 - 5159` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x285 s.d. +0x286` | `5160 - 5175` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x287 s.d. +0x288` | `5176 - 5191` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x289 s.d. +0x28a` | `5192 - 5207` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x28b s.d. +0x28c` | `5208 - 5223` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x28d s.d. +0x28e` | `5224 - 5239` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x28f s.d. +0x290` | `5240 - 5255` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x291 s.d. +0x292` | `5256 - 5271` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x293 s.d. +0x294` | `5272 - 5287` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x295 s.d. +0x296` | `5288 - 5303` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x297 s.d. +0x298` | `5304 - 5319` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x299 s.d. +0x29a` | `5320 - 5335` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x29b s.d. +0x29c` | `5336 - 5351` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x29d s.d. +0x29e` | `5352 - 5367` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x29f s.d. +0x2a0` | `5368 - 5383` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2a1 s.d. +0x2a2` | `5384 - 5399` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2a3 s.d. +0x2a4` | `5400 - 5415` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2a5 s.d. +0x2a6` | `5416 - 5431` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2a7 s.d. +0x2a8` | `5432 - 5447` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2a9 s.d. +0x2aa` | `5448 - 5463` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2ab s.d. +0x2ac` | `5464 - 5479` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2ad s.d. +0x2ae` | `5480 - 5495` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2af s.d. +0x2b0` | `5496 - 5511` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2b1 s.d. +0x2b2` | `5512 - 5527` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2b3 s.d. +0x2b4` | `5528 - 5543` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2b5 s.d. +0x2b6` | `5544 - 5559` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2b7 s.d. +0x2b8` | `5560 - 5575` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2b9 s.d. +0x2ba` | `5576 - 5591` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2bb s.d. +0x2bc` | `5592 - 5607` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2bd s.d. +0x2be` | `5608 - 5623` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2bf s.d. +0x2c0` | `5624 - 5639` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2c1 s.d. +0x2c2` | `5640 - 5655` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2c3 s.d. +0x2c4` | `5656 - 5671` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2c5 s.d. +0x2c6` | `5672 - 5687` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2c7 s.d. +0x2c8` | `5688 - 5703` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2c9 s.d. +0x2ca` | `5704 - 5719` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2cb s.d. +0x2cc` | `5720 - 5735` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2cd s.d. +0x2ce` | `5736 - 5751` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2cf s.d. +0x2d0` | `5752 - 5767` | 2 Byte | `uint16` | `00 46` | 17920 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 17920 |
| `+0x2d1 s.d. +0x2d2` | `5768 - 5783` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2d3 s.d. +0x2d4` | `5784 - 5799` | 2 Byte | `uint16` | `00 e9` | 59648 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 59648 |
| `+0x2d5 s.d. +0x2d6` | `5800 - 5815` | 2 Byte | `uint16` | `07 00` | 7 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 7 |
| `+0x2d7 s.d. +0x2d8` | `5816 - 5831` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2d9 s.d. +0x2da` | `5832 - 5847` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2db s.d. +0x2dc` | `5848 - 5863` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2dd s.d. +0x2de` | `5864 - 5879` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2df s.d. +0x2e0` | `5880 - 5895` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2e1 s.d. +0x2e2` | `5896 - 5911` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2e3 s.d. +0x2e4` | `5912 - 5927` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2e5 s.d. +0x2e6` | `5928 - 5943` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2e7 s.d. +0x2e8` | `5944 - 5959` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2e9 s.d. +0x2ea` | `5960 - 5975` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2eb s.d. +0x2ec` | `5976 - 5991` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2ed s.d. +0x2ee` | `5992 - 6007` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2ef s.d. +0x2f0` | `6008 - 6023` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2f1 s.d. +0x2f2` | `6024 - 6039` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2f3 s.d. +0x2f4` | `6040 - 6055` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2f5 s.d. +0x2f6` | `6056 - 6071` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2f7 s.d. +0x2f8` | `6072 - 6087` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2f9 s.d. +0x2fa` | `6088 - 6103` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2fb s.d. +0x2fc` | `6104 - 6119` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2fd s.d. +0x2fe` | `6120 - 6135` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x2ff s.d. +0x300` | `6136 - 6151` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x301 s.d. +0x302` | `6152 - 6167` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x303 s.d. +0x304` | `6168 - 6183` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x305 s.d. +0x306` | `6184 - 6199` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x307 s.d. +0x308` | `6200 - 6215` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x309 s.d. +0x30a` | `6216 - 6231` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x30b s.d. +0x30c` | `6232 - 6247` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x30d s.d. +0x30e` | `6248 - 6263` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x30f s.d. +0x310` | `6264 - 6279` | 2 Byte | `uint16` | `00 e0` | 57344 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 57344 |
| `+0x311 s.d. +0x312` | `6280 - 6295` | 2 Byte | `uint16` | `ca ed` | 60874 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 60874 |
| `+0x313 s.d. +0x314` | `6296 - 6311` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x315 s.d. +0x316` | `6312 - 6327` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x317 s.d. +0x318` | `6328 - 6343` | 2 Byte | `uint16` | `00 c8` | 51200 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 51200 |
| `+0x319 s.d. +0x31a` | `6344 - 6359` | 2 Byte | `uint16` | `91 25` | 9617 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 9617 |
| `+0x31b s.d. +0x31c` | `6360 - 6375` | 2 Byte | `uint16` | `bd 00` | 189 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 189 |
| `+0x31d s.d. +0x31e` | `6376 - 6391` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x31f s.d. +0x320` | `6392 - 6407` | 2 Byte | `uint16` | `00 6a` | 27136 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 27136 |
| `+0x321 s.d. +0x322` | `6408 - 6423` | 2 Byte | `uint16` | `4f c0` | 49231 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 49231 |
| `+0x323 s.d. +0x324` | `6424 - 6439` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x325 s.d. +0x326` | `6440 - 6455` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x327 s.d. +0x328` | `6456 - 6471` | 2 Byte | `uint16` | `00 ac` | 44032 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 44032 |
| `+0x329 s.d. +0x32a` | `6472 - 6487` | 2 Byte | `uint16` | `5c bd` | 48476 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 48476 |
| `+0x32b s.d. +0x32c` | `6488 - 6503` | 2 Byte | `uint16` | `cc 00` | 204 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 204 |
| `+0x32d s.d. +0x32e` | `6504 - 6519` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x32f s.d. +0x330` | `6520 - 6535` | 2 Byte | `uint16` | `00 68` | 26624 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 26624 |
| `+0x331 s.d. +0x332` | `6536 - 6551` | 2 Byte | `uint16` | `6b 47` | 18283 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 18283 |
| `+0x333 s.d. +0x334` | `6552 - 6567` | 2 Byte | `uint16` | `b2 00` | 178 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 178 |
| `+0x335 s.d. +0x336` | `6568 - 6583` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x337 s.d. +0x338` | `6584 - 6599` | 2 Byte | `uint16` | `00 b0` | 45056 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 45056 |
| `+0x339 s.d. +0x33a` | `6600 - 6615` | 2 Byte | `uint16` | `bf 21` | 8639 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 8639 |
| `+0x33b s.d. +0x33c` | `6616 - 6631` | 2 Byte | `uint16` | `a4 00` | 164 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 164 |
| `+0x33d s.d. +0x33e` | `6632 - 6647` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x33f s.d. +0x340` | `6648 - 6663` | 2 Byte | `uint16` | `00 50` | 20480 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 20480 |
| `+0x341 s.d. +0x342` | `6664 - 6679` | 2 Byte | `uint16` | `b9 91` | 37305 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 37305 |
| `+0x343 s.d. +0x344` | `6680 - 6695` | 2 Byte | `uint16` | `a4 00` | 164 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 164 |
| `+0x345 s.d. +0x346` | `6696 - 6711` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x347 s.d. +0x348` | `6712 - 6727` | 2 Byte | `uint16` | `00 b0` | 45056 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 45056 |
| `+0x349 s.d. +0x34a` | `6728 - 6743` | 2 Byte | `uint16` | `bf 21` | 8639 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 8639 |
| `+0x34b s.d. +0x34c` | `6744 - 6759` | 2 Byte | `uint16` | `a4 00` | 164 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 164 |
| `+0x34d s.d. +0x34e` | `6760 - 6775` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x34f s.d. +0x350` | `6776 - 6791` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x351 s.d. +0x352` | `6792 - 6807` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x353 s.d. +0x354` | `6808 - 6823` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x355 s.d. +0x356` | `6824 - 6839` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x357 s.d. +0x358` | `6840 - 6855` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x359 s.d. +0x35a` | `6856 - 6871` | 2 Byte | `uint16` | `00 80` | 32768 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 32768 |
| `+0x35b s.d. +0x35c` | `6872 - 6887` | 2 Byte | `uint16` | `3f 4c` | 19519 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 19519 |
| `+0x35d s.d. +0x35e` | `6888 - 6903` | 2 Byte | `uint16` | `00 b6` | 46592 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 46592 |
| `+0x35f s.d. +0x360` | `6904 - 6919` | 2 Byte | `uint16` | `00 28` | 10240 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 10240 |
| `+0x361 s.d. +0x362` | `6920 - 6935` | 2 Byte | `uint16` | `1b ea` | 59931 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 59931 |
| `+0x363 s.d. +0x364` | `6936 - 6951` | 2 Byte | `uint16` | `07 19` | 6407 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 6407 |
| `+0x365 s.d. +0x366` | `6952 - 6967` | 2 Byte | `uint16` | `59 ea` | 59993 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 59993 |
| `+0x367 s.d. +0x368` | `6968 - 6983` | 2 Byte | `uint16` | `07 4e` | 19975 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 19975 |
| `+0x369 s.d. +0x36a` | `6984 - 6999` | 2 Byte | `uint16` | `6e 00` | 110 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 110 |
| `+0x36b s.d. +0x36c` | `7000 - 7015` | 2 Byte | `uint16` | `00 ff` | 65280 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65280 |
| `+0x36d s.d. +0x36e` | `7016 - 7031` | 2 Byte | `uint16` | `ff 00` | 255 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 255 |
| `+0x36f s.d. +0x370` | `7032 - 7047` | 2 Byte | `uint16` | `c0 ff` | 65472 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65472 |
| `+0x371 s.d. +0x372` | `7048 - 7063` | 2 Byte | `uint16` | `ff 00` | 255 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 255 |
| `+0x373 s.d. +0x374` | `7064 - 7079` | 2 Byte | `uint16` | `c0 ff` | 65472 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65472 |
| `+0x375 s.d. +0x376` | `7080 - 7095` | 2 Byte | `uint16` | `ff 00` | 255 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 255 |
| `+0x377 s.d. +0x378` | `7096 - 7111` | 2 Byte | `uint16` | `c0 56` | 22208 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 22208 |
| `+0x379 s.d. +0x37a` | `7112 - 7127` | 2 Byte | `uint16` | `00 05` | 1280 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1280 |
| `+0x37b s.d. +0x37c` | `7128 - 7143` | 2 Byte | `uint16` | `00 19` | 6400 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 6400 |
| `+0x37d s.d. +0x37e` | `7144 - 7159` | 2 Byte | `uint16` | `0b 40` | 16395 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 16395 |
| `+0x37f s.d. +0x380` | `7160 - 7175` | 2 Byte | `uint16` | `00 98` | 38912 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 38912 |
| `+0x381 s.d. +0x382` | `7176 - 7191` | 2 Byte | `uint16` | `52 f7` | 63314 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 63314 |
| `+0x383 s.d. +0x384` | `7192 - 7207` | 2 Byte | `uint16` | `b0 00` | 176 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 176 |
| `+0x385 s.d. +0x386` | `7208 - 7223` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x387 s.d. +0x388` | `7224 - 7239` | 2 Byte | `uint16` | `00 90` | 36864 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 36864 |
| `+0x389 s.d. +0x38a` | `7240 - 7255` | 2 Byte | `uint16` | `a2 eb` | 60322 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 60322 |
| `+0x38b s.d. +0x38c` | `7256 - 7271` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x38d s.d. +0x38e` | `7272 - 7287` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x38f s.d. +0x390` | `7288 - 7303` | 2 Byte | `uint16` | `00 b0` | 45056 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 45056 |
| `+0x391 s.d. +0x392` | `7304 - 7319` | 2 Byte | `uint16` | `a2 eb` | 60322 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 60322 |
| `+0x393 s.d. +0x394` | `7320 - 7335` | 2 Byte | `uint16` | `b4 00` | 180 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 180 |
| `+0x395 s.d. +0x396` | `7336 - 7351` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x397 s.d. +0x398` | `7352 - 7367` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x399 s.d. +0x39a` | `7368 - 7383` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x39b s.d. +0x39c` | `7384 - 7399` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x39d s.d. +0x39e` | `7400 - 7415` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x39f s.d. +0x3a0` | `7416 - 7431` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x3a1 s.d. +0x3a2` | `7432 - 7447` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x3a3 s.d. +0x3a4` | `7448 - 7463` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x3a5 s.d. +0x3a6` | `7464 - 7479` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x3a7 s.d. +0x3a8` | `7480 - 7495` | 2 Byte | `uint16` | `00 ae` | 44544 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 44544 |
| `+0x3a9 s.d. +0x3aa` | `7496 - 7511` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x3ab s.d. +0x3ac` | `7512 - 7527` | 2 Byte | `uint16` | `00 01` | 256 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 256 |
| `+0x3ad s.d. +0x3ae` | `7528 - 7543` | 2 Byte | `uint16` | `00 6c` | 27648 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 27648 |
| `+0x3af s.d. +0x3b0` | `7544 - 7559` | 2 Byte | `uint16` | `07 01` | 263 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 263 |
| `+0x3b1 s.d. +0x3b2` | `7560 - 7575` | 2 Byte | `uint16` | `00 6c` | 27648 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 27648 |
| `+0x3b3 s.d. +0x3b4` | `7576 - 7591` | 2 Byte | `uint16` | `07 01` | 263 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 263 |
| `+0x3b5 s.d. +0x3b6` | `7592 - 7607` | 2 Byte | `uint16` | `00 6c` | 27648 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 27648 |
| `+0x3b7 s.d. +0x3b8` | `7608 - 7623` | 2 Byte | `uint16` | `07 07` | 1799 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1799 |
| `+0x3b9 s.d. +0x3ba` | `7624 - 7639` | 2 Byte | `uint16` | `00 04` | 1024 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1024 |
| `+0x3bb s.d. +0x3bc` | `7640 - 7655` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x3bd s.d. +0x3be` | `7656 - 7671` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x3bf s.d. +0x3c0` | `7672 - 7687` | 2 Byte | `uint16` | `00 04` | 1024 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1024 |
| `+0x3c1 s.d. +0x3c2` | `7688 - 7703` | 2 Byte | `uint16` | `00 14` | 5120 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 5120 |
| `+0x3c3 s.d. +0x3c4` | `7704 - 7719` | 2 Byte | `uint16` | `00 dc` | 56320 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 56320 |
| `+0x3c5 s.d. +0x3c6` | `7720 - 7735` | 2 Byte | `uint16` | `00 14` | 5120 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 5120 |
| `+0x3c7 s.d. +0x3c8` | `7736 - 7751` | 2 Byte | `uint16` | `00 1b` | 6912 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 6912 |
| `+0x3c9 s.d. +0x3ca` | `7752 - 7767` | 2 Byte | `uint16` | `01 ff` | 65281 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65281 |
| `+0x3cb s.d. +0x3cc` | `7768 - 7783` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x3cd s.d. +0x3ce` | `7784 - 7799` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x3cf s.d. +0x3d0` | `7800 - 7815` | 2 Byte | `uint16` | `00 0f` | 3840 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 3840 |
| `+0x3d1 s.d. +0x3d2` | `7816 - 7831` | 2 Byte | `uint16` | `00 ff` | 65280 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65280 |
| `+0x3d3 s.d. +0x3d4` | `7832 - 7847` | 2 Byte | `uint16` | `32 2f` | 12082 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 12082 |
| `+0x3d5 s.d. +0x3d6` | `7848 - 7863` | 2 Byte | `uint16` | `9c 9c` | 40092 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 40092 |
| `+0x3d7 s.d. +0x3d8` | `7864 - 7879` | 2 Byte | `uint16` | `32 32` | 12850 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 12850 |
| `+0x3d9 s.d. +0x3da` | `7880 - 7895` | 2 Byte | `uint16` | `32 05` | 1330 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1330 |
| `+0x3db s.d. +0x3dc` | `7896 - 7911` | 2 Byte | `uint16` | `0d 03` | 781 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 781 |
| `+0x3dd s.d. +0x3de` | `7912 - 7927` | 2 Byte | `uint16` | `02 00` | 2 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 2 |
| `+0x3df s.d. +0x3e0` | `7928 - 7943` | 2 Byte | `uint16` | `00 70` | 28672 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 28672 |
| `+0x3e1 s.d. +0x3e2` | `7944 - 7959` | 2 Byte | `uint16` | `7d 23` | 9085 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 9085 |
| `+0x3e3 s.d. +0x3e4` | `7960 - 7975` | 2 Byte | `uint16` | `00 ff` | 65280 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65280 |
| `+0x3e5 s.d. +0x3e6` | `7976 - 7991` | 2 Byte | `uint16` | `ff ff` | 65535 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65535 |
| `+0x3e7 s.d. +0x3e8` | `7992 - 8007` | 2 Byte | `uint16` | `ff 00` | 255 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 255 |
| `+0x3e9 s.d. +0x3ea` | `8008 - 8023` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x3eb s.d. +0x3ec` | `8024 - 8039` | 2 Byte | `uint16` | `00 52` | 20992 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 20992 |
| `+0x3ed s.d. +0x3ee` | `8040 - 8055` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x3ef s.d. +0x3f0` | `8056 - 8071` | 2 Byte | `uint16` | `00 ff` | 65280 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65280 |
| `+0x3f1 s.d. +0x3f2` | `8072 - 8087` | 2 Byte | `uint16` | `ff ff` | 65535 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65535 |
| `+0x3f3 s.d. +0x3f4` | `8088 - 8103` | 2 Byte | `uint16` | `ff ff` | 65535 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65535 |
| `+0x3f5 s.d. +0x3f6` | `8104 - 8119` | 2 Byte | `uint16` | `ff ff` | 65535 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 65535 |
| `+0x3f7 s.d. +0x3f8` | `8120 - 8135` | 2 Byte | `uint16` | `ff 00` | 255 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 255 |
| `+0x3f9 s.d. +0x3fa` | `8136 - 8151` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x3fb s.d. +0x3fc` | `8152 - 8167` | 2 Byte | `uint16` | `00 01` | 256 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 256 |
| `+0x3fd s.d. +0x3fe` | `8168 - 8183` | 2 Byte | `uint16` | `00 6c` | 27648 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 27648 |
| `+0x3ff s.d. +0x400` | `8184 - 8199` | 2 Byte | `uint16` | `07 01` | 263 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 263 |
| `+0x401 s.d. +0x402` | `8200 - 8215` | 2 Byte | `uint16` | `00 6c` | 27648 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 27648 |
| `+0x403 s.d. +0x404` | `8216 - 8231` | 2 Byte | `uint16` | `07 3a` | 14855 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 14855 |
| `+0x405 s.d. +0x406` | `8232 - 8247` | 2 Byte | `uint16` | `20 00` | 32 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 32 |
| `+0x407 s.d. +0x408` | `8248 - 8263` | 2 Byte | `uint16` | `00 d4` | 54272 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 54272 |
| `+0x409 s.d. +0x40a` | `8264 - 8279` | 2 Byte | `uint16` | `26 d6` | 54822 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 54822 |
| `+0x40b s.d. +0x40c` | `8280 - 8295` | 2 Byte | `uint16` | `10 fd` | 64784 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 64784 |
| `+0x40d s.d. +0x40e` | `8296 - 8311` | 2 Byte | `uint16` | `0f e4` | 58383 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 58383 |
| `+0x40f s.d. +0x410` | `8312 - 8327` | 2 Byte | `uint16` | `06 78` | 30726 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 30726 |
| `+0x411 s.d. +0x412` | `8328 - 8343` | 2 Byte | `uint16` | `00 81` | 33024 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 33024 |
| `+0x413 s.d. +0x414` | `8344 - 8359` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x415 s.d. +0x416` | `8360 - 8375` | 2 Byte | `uint16` | `00 00` | 0 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 0 |
| `+0x417 s.d. +0x418` | `8376 - 8391` | 2 Byte | `uint16` | `00 01` | 256 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 256 |
| `+0x419 s.d. +0x41a` | `8392 - 8407` | 2 Byte | `uint16` | `01 01` | 257 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 257 |
| `+0x41b s.d. +0x41c` | `8408 - 8423` | 2 Byte | `uint16` | `14 10` | 4116 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 4116 |
| `+0x41d s.d. +0x41e` | `8424 - 8439` | 2 Byte | `uint16` | `10 01` | 272 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 272 |
| `+0x41f s.d. +0x420` | `8440 - 8455` | 2 Byte | `uint16` | `01 01` | 257 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 257 |
| `+0x421 s.d. +0x422` | `8456 - 8471` | 2 Byte | `uint16` | `01 01` | 257 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 257 |
| `+0x423 s.d. +0x424` | `8472 - 8487` | 2 Byte | `uint16` | `01 01` | 257 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 257 |
| `+0x425 s.d. +0x426` | `8488 - 8503` | 2 Byte | `uint16` | `01 01` | 257 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 257 |
| `+0x427 s.d. +0x428` | `8504 - 8519` | 2 Byte | `uint16` | `20 1d` | 7456 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 7456 |
| `+0x429 s.d. +0x42a` | `8520 - 8535` | 2 Byte | `uint16` | `1b 3a` | 14875 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 14875 |
| `+0x42b s.d. +0x42c` | `8536 - 8551` | 2 Byte | `uint16` | `22 42` | 16930 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 16930 |
| `+0x42d s.d. +0x42e` | `8552 - 8567` | 2 Byte | `uint16` | `31 30` | 12337 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 12337 |
| `+0x42f s.d. +0x430` | `8568 - 8583` | 2 Byte | `uint16` | `1e 54` | 21534 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 21534 |
| `+0x431 s.d. +0x432` | `8584 - 8599` | 2 Byte | `uint16` | `2f 05` | 1327 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1327 |
| `+0x433 s.d. +0x434` | `8600 - 8615` | 2 Byte | `uint16` | `0a 0a` | 2570 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 2570 |
| `+0x435 s.d. +0x436` | `8616 - 8631` | 2 Byte | `uint16` | `05 05` | 1285 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1285 |
| `+0x437 s.d. +0x438` | `8632 - 8647` | 2 Byte | `uint16` | `05 44` | 17413 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 17413 |
| `+0x439 s.d. +0x43a` | `8648 - 8663` | 2 Byte | `uint16` | `3d 0f` | 3901 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 3901 |
| `+0x43b s.d. +0x43c` | `8664 - 8679` | 2 Byte | `uint16` | `44 0f` | 3908 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 3908 |
| `+0x43d s.d. +0x43e` | `8680 - 8695` | 2 Byte | `uint16` | `2f 38` | 14383 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 14383 |
| `+0x43f s.d. +0x440` | `8696 - 8711` | 2 Byte | `uint16` | `37 64` | 25655 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 25655 |
| `+0x441 s.d. +0x442` | `8712 - 8727` | 2 Byte | `uint16` | `1a 1e` | 7706 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 7706 |
| `+0x443 s.d. +0x444` | `8728 - 8743` | 2 Byte | `uint16` | `3d 4a` | 19005 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 19005 |
| `+0x445 s.d. +0x446` | `8744 - 8759` | 2 Byte | `uint16` | `15 0f` | 3861 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 3861 |
| `+0x447 s.d. +0x448` | `8760 - 8775` | 2 Byte | `uint16` | `0f 05` | 1295 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 1295 |
| `+0x449 s.d. +0x44a` | `8776 - 8791` | 2 Byte | `uint16` | `3d 12` | 4669 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 4669 |
| `+0x44b s.d. +0x44c` | `8792 - 8807` | 2 Byte | `uint16` | `38 44` | 17464 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 17464 |
| `+0x44d s.d. +0x44e` | `8808 - 8823` | 2 Byte | `uint16` | `38 39` | 14648 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 14648 |
| `+0x44f s.d. +0x450` | `8824 - 8839` | 2 Byte | `uint16` | `29 3c` | 15401 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 15401 |
| `+0x451 s.d. +0x452` | `8840 - 8855` | 2 Byte | `uint16` | `40 43` | 17216 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 17216 |
| `+0x453 s.d. +0x454` | `8856 - 8871` | 2 Byte | `uint16` | `28 2d` | 11560 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 11560 |
| `+0x455 s.d. +0x456` | `8872 - 8887` | 2 Byte | `uint16` | `42 4b` | 19266 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 19266 |
| `+0x457 s.d. +0x457` | `8888 - 8895` | 1 Byte | `uint8` | `23` | 35 | Raw Scalar (Dirty Field) | Nilai mentah numerik: 35 |


---

## 6. Struktur Data Global Game Lainnya

### A. Tabel Global (`BaseAddress + 0x642cc70` pada FM 24.2.0)
* **Offset `-0x70`** (`std::vector<Tactic*>`): Memuat 3 elemen pointer taktik (Tactic 1, Tactic 2, Tactic 3). Masing-masing taktik memuat mentality pada offset `+0x70` dan 11 slot pemain (24 byte per slot) dengan koordinat lapangan mentah X: 0–20 dan Y: 0–6.
* **Offset `-0x18`** (`std::vector<Team*>`): Memuat 2 elemen pointer tim (Tim Senior & Tim Cadangan/U21). Di dalam objek tim terdapat pointer menuju daftar pemain aktif.
* **Offset `+0x00`**: Pointer tabel global entitas aktif.
* **Offset `+0xB0`**: Pointer database global seluruh orang in-game (`People Vector`).

### B. Struktur Klub / Tim (`Club Struct`, Vtable `0x145a51f38`)
* **Offset `+0x00`**: Pointer Vtable (`0x145a51f38`).
* **Offset `+0x10`**: `std::vector<Player*>` (start, finish, end-of-storage) yang memuat seluruh pointer pemain skuad aktif klub tersebut.
* **Offset `+0x38`**: Pointer nama pendek klub (`[uint32 len][string]`).
* **Offset `+0xC8`**: Pointer nama lengkap klub (misal: "Olympique Lyonnais", "Boca", "Manchester United").
* **Offset `+0x1D8`**: Pointer objek divisi / kompetisi liga yang diikuti klub.

### C. Struktur Master Kompetisi Dunia (`0x510` Bytes / 1.296 Bytes)
* **Alokasi Heap Master**: Berada pada rentang `0x81000000` s.d. `0x81fa0000` (15,9 MB, mencakup 5.925 kompetisi dunia).
* **Ukuran Struct**: Tetap `0x510` byte dengan stride linier.
* **Peta Offset Struct**:
  * **Offset `-0x38` / `-0x3C`** (`uint32`): Unique ID (UID resmi kompetisi di FM).
  * **Offset `+0x00`** (`uint64 ptr`): Pointer Nama Lengkap Kompetisi (`[uint32 len][UTF-8 string]`).
  * **Offset `+0x08`** (`uint64 ptr`): Pointer Nama Pendek Kompetisi.
  * **Offset `+0x10`** (`uint64 ptr`): Pointer Kode Singkatan (misal: `L1`, `BPD`, `FAC`).
  * **Offset `+0x18`** (`uint64 ptr`): Pointer Asosiasi Negara (`Nation*`).
  * **Offset `+0x20`** (`uint64 ptr`): Vector Klub Peserta Kompetisi (`std::vector<Club*>`).
  * **Offset `+0xB0`** (`uint16`): Reputasi Kompetisi (skala 1-200).

---

### Status Khusus Pemetaan Posisi (+0x30 s.d. +0x3E)
* **Posisi Terverifikasi & Terkunci (Ground Truth)**:
  1. `+0x37` (Slot 7): **MC** (Validasi Nicolás Gauna = 12 / Competent)
  2. `+0x3B` (Slot 11): **AMR** (Validasi Nicolás Gauna = 16 / Accomplished)
  3. `+0x3C` (Slot 12): **STC** (Validasi Nicolás Gauna = 20 / Natural)
* **Pending Verifikasi (Open Items)**:
  * 12 slot posisi lainnya (`GK, SW, DL, DC, DR, DM, ML, MR, AML, AMC, WBL, WBR` pada offset `+0x30..+0x36`, `+0x38..+0x3A`, dan `+0x3D..+0x3E`) **belum dikunci** dan akan diverifikasi satu per satu menggunakan sampel pemain spesifik berikutnya.

### D. Rekap Kesimpulan Audit
1. **Pemisahan Blok Profil vs Performa**: Memori FM24 memisahkan secara tegas antara kapasitas/profil statis pemain (disimpan di struct pemain `0x458`) dengan rekam jejak performa statistik (disimpan di tabel heap eksternal).
2. **Penentuan Musim yang Presisi**: Dengan ditemukannya pointer kalender in-game (`26 Oct 2026`), penentuan musim harus mengacu pada aturan siklus Juli-Juni (Bulan 10 $\ge$ 7 $\implies$ Musim 2026/2027).
3. **Pemberantasan False Positive**: Semua pointer dan field yang belum terdefinisi disajikan apa adanya sebagai *dirty data*, menjamin tidak ada lagi rekayasa asumsi atau ketergantungan pada file ekspor `form.html`.

---

## 7. Mandatory Identifier Biner: Pemisahan Mutlak Pemain vs Staf (Verified 29 Okt 2026)

Pengujian live memori RAM proses `fm.exe` (PID 15504) terhadap **Erling Haaland (Pemain)** berhadapan dengan **Joel Glazer (Owner)**, **Sir Alex Ferguson (Director)**, dan **Michael Carrick (Manager)** mengisolasi pembeda biner pasti:

### A. VTable Pointer pada Offset `+0xC8` (Primary Discriminator)
* **Pemain (`TFMPlayer`)**: Menunjuk ke pointer tabel fungsi virtual C++ resmi di dalam image binary `fm.exe` (`0x145a4ee28`).
* **Staf (`TFMStaff` / `TFMNonPlayer`)**: Bernilai **`0x0` (NULL)**.

$$\mathbf{VTable(+0xC8) \ge 0x140000000 \ \land \ VTable(+0xC8) < 0x148000000} \implies \mathbf{PEMAIN}$$
$$\mathbf{VTable(+0xC8) == 0x0} \implies \mathbf{NON-PEMAIN / STAF}$$

### B. Payload Block `+0x10` s.d. `+0x25` (Secondary Discriminator)
* **Pemain**: Berisi 24-byte payload biner simulasi pertandingan padat non-zero.
* **Staf**: 100% Zero (`0x00 00 00 00...`).

### C. Kebugaran Bertanding `+0x26` (Tertiary Discriminator)
* **Pemain**: `Condition > 0` (skala 1-10.000).
* **Staf**: `Condition == 0`.

*Bukti Lengkap Terlampir*: `to windows/evidence/MANDATORY_IDENTIFIER_PLAYER_VS_STAFF.md`.
