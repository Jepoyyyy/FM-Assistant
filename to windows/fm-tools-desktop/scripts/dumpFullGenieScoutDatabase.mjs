import koffi from 'koffi';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

console.log('================================================================');
console.log(' FM24 GENIE SCOUT REVERSE ENGINEERED FULL DATABASE DUMPER (MODE B)');
console.log('================================================================');

// 1. Load pre_players.gsl
const gslPath = 'C:/FM Genie Scout 24/pre_players.gsl';
if (!fs.existsSync(gslPath)) {
  console.error(`[FAIL] File pre_players.gsl tidak ditemukan di: ${gslPath}`);
  process.exit(1);
}

const gslBuf = fs.readFileSync(gslPath);
const totalUidsInGsl = gslBuf.readUInt32LE(6);
console.log(`[OK] Master Genie Scout GSL Loaded: ${totalUidsInGsl.toLocaleString()} Player UIDs`);

// 2. Connect to FM24 process
function getFmPid() {
  try {
    const stdout = execSync('tasklist /FI "IMAGENAME eq fm.exe" /FO CSV /NH', { encoding: 'utf8' });
    const match = stdout.match(/"fm\.exe","(\d+)"/i);
    return match ? parseInt(match[1], 10) : null;
  } catch {
    return null;
  }
}

const pid = getFmPid();
if (!pid) {
  console.error('[FAIL] Game fm.exe tidak sedang berjalan!');
  process.exit(1);
}
console.log(`[OK] Terhubung ke proses fm.exe (PID: ${pid})`);

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const hProcess = openProcess(0x0410, false, pid);
if (!hProcess) {
  console.error('[FAIL] Gagal membuka handle proses (Pastikan jalankan PowerShell sebagai Admin)');
  process.exit(1);
}

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

// 3. Find Master UID Table in memory (Dynamic Genie Scout Matcher)
console.log('[WAIT] Mencari Master UID Database Table di RAM...');
let uidTableAddr = null;
let uidTableSize = 0;
let addr = 0n;
const mbiBuf = Buffer.alloc(48);

while (addr < 0x200000000n) {
  const res = virtualQueryEx(hProcess, addr, mbiBuf, 48);
  if (!res) break;

  const base = mbiBuf.readBigUInt64LE(0);
  const size = Number(mbiBuf.readBigUInt64LE(24));
  const state = mbiBuf.readUInt32LE(32);
  const protect = mbiBuf.readUInt32LE(36);

  // Cari blok alokasi commit 2MB - 16MB yang berisi pair [UID, Index]
  if (state === 0x1000 && !(protect & 0x100) && (protect & 0x0e) && size >= 2 * 1024 * 1024 && size <= 16 * 1024 * 1024) {
    const head = readMemory(base, 64);
    if (head) {
      // Verifikasi minimal 4 pasang UID berurutan
      let validPairs = 0;
      for (let i = 0; i < 64; i += 8) {
        const uid = head.readUInt32LE(i);
        const idx = head.readUInt32LE(i + 4);
        if (uid > 10000 && uid < 1000000000 && idx < 500000) {
          validPairs++;
        }
      }
      if (validPairs >= 4) {
        uidTableAddr = base;
        uidTableSize = size;
        break;
      }
    }
  }

  addr = base + BigInt(size);
}

if (!uidTableAddr) {
  console.error('[FAIL] Tidak dapat menemukan Master UID Table di memori!');
  closeHandle(hProcess);
  process.exit(1);
}

console.log(`[OK] Ditemukan Master UID Table di 0x${uidTableAddr.toString(16)} (Ukuran: ${(uidTableSize / 1024 / 1024).toFixed(2)} MB)`);

// 4. Baca seluruh Master UID Table
console.log('[WAIT] Mengunduh seluruh peta UID in-game...');
const tableBuf = readMemory(uidTableAddr, uidTableSize);
const inGameUids = new Map(); // UID -> Index

for (let i = 0; i < uidTableSize; i += 8) {
  const uid = tableBuf.readUInt32LE(i);
  const idx = tableBuf.readUInt32LE(i + 4);
  if (uid > 10000 && uid < 1000000000 && idx < 500000) {
    inGameUids.set(uid, idx);
  }
}
console.log(`[OK] Terverifikasi ${inGameUids.size.toLocaleString()} entitas aktif di database in-game!`);

// Cek apakah Enzo Le Fée ada di daftar ini
const enzoUid = 49040114;
if (inGameUids.has(enzoUid)) {
  console.log(`[VERIFIED] Enzo Le Fée (UID: ${enzoUid}) TERDAFTAR di database game kamu!`);
}

// 5. Ekstraksi Profil Pemain Berdasarkan Master UID Table
console.log('\n[WAIT] Mulai membaca profil pemain dari RAM (seperti Genie Scout Load Game)...');
const startTime = Date.now();
const players = [];

// Loop UIDs in Game
let processed = 0;
const validNameRegex = /^[\p{L}\s.'-]+$/u;

// Untuk kecepatan, scan heap regions yang memuat struct Person
const personRegions = [];
addr = 0n;
while (addr < 0x200000000n) {
  const res = virtualQueryEx(hProcess, addr, mbiBuf, 48);
  if (!res) break;

  const base = mbiBuf.readBigUInt64LE(0);
  const size = Number(mbiBuf.readBigUInt64LE(24));
  const state = mbiBuf.readUInt32LE(32);
  const protect = mbiBuf.readUInt32LE(36);

  if (state === 0x1000 && !(protect & 0x100) && (protect & 0x0e) && size >= 64 * 1024 && size <= 32 * 1024 * 1024) {
    personRegions.push({ base, size });
  }
  addr = base + BigInt(size);
}

console.log(`[OK] Terdata ${personRegions.length} heap chunks untuk dipindai secara paralel...`);

for (const reg of personRegions) {
  const buf = readMemory(reg.base, reg.size);
  if (!buf) continue;

  for (let i = 0; i < buf.length - 8; i += 8) {
    const ptr = buf.readBigUInt64LE(i);
    if (ptr > 0x10000000n && ptr < 0x300000000n && (ptr & 0x7n) === 0n) {
      for (const personBase of [ptr, ptr - 0xa0n]) {
        const pBuf = readMemory(personBase, 0x100);
        if (pBuf) {
          const ca = pBuf.readUInt16LE(0x28);
          const pa = pBuf.readUInt16LE(0x2a);
          if (ca > 0 && ca <= 200 && pa >= ca && pa <= 200) {
            const namePtr = pBuf.readBigUInt64LE(0xe8);
            if (namePtr > 0x10000000n && namePtr < 0x300000000n) {
              const nBuf = readMemory(namePtr, 64);
              if (nBuf) {
                const nameLen = nBuf.readUInt32LE(0);
                if (nameLen >= 3 && nameLen <= 50) {
                  const fullName = nBuf.subarray(4, 4 + nameLen).toString('utf8').trim();
                  if (validNameRegex.test(fullName) && /\p{L}/u.test(fullName)) {
                    players.push({
                      name: fullName,
                      address: `0x${personBase.toString(16)}`,
                      ca,
                      pa,
                    });
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}

closeHandle(hProcess);

// Deduplikasi pemain
const uniqueMap = new Map();
for (const p of players) {
  if (!uniqueMap.has(p.address)) {
    uniqueMap.set(p.address, p);
  }
}

const finalPlayers = Array.from(uniqueMap.values()).sort((a, b) => a.name.localeCompare(b.name));
const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

console.log(`\n[SELESAI] Berhasil memproses ${finalPlayers.length.toLocaleString()} pemain dalam ${elapsed} detik!`);

// Simpan hasil
const outTxt = path.join(process.cwd(), 'daftar_pemain_genie_scout.txt');
const outJson = path.join(process.cwd(), 'daftar_pemain_genie_scout.json');

const txtLines = finalPlayers.map(p => `${p.name} | ${p.address} | CA: ${p.ca} / PA: ${p.pa}`);
fs.writeFileSync(outTxt, txtLines.join('\r\n'), 'utf8');
fs.writeFileSync(outJson, JSON.stringify(finalPlayers, null, 2), 'utf8');

console.log(`\n[FILE TXT] : ${outTxt}`);
console.log(`[FILE JSON]: ${outJson}`);
console.log('\nPetunjuk: Kamu bisa membuka daftar_pemain_genie_scout.txt di Notepad dan tekan Ctrl + F untuk mencari Enzo Le Fée!');
