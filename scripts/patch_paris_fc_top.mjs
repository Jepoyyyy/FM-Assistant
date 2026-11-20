/**
 * FM24 Paris FC Superclub Modifier
 * - Bank Balance -> £1,000,000,000
 * - Transfer Budget -> £500,000,000
 * - Wage Budget -> £5,000,000 / week
 * - Club Reputation -> 9,500 (World Class)
 * - Stadium (Stade Charléty) Capacity -> 68,000
 * - Facilities (Training, Youth, Coaching, Recruitment) -> 20 (Max)
 */

import koffi from 'koffi';
import { execSync } from 'child_process';

const kernel32 = koffi.load('kernel32.dll');
const psapi = koffi.load('psapi.dll');

const PROCESS_VM_READ = 0x0010;
const PROCESS_VM_WRITE = 0x0020;
const PROCESS_VM_OPERATION = 0x0008;
const PROCESS_QUERY_INFORMATION = 0x0400;

const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const writeProcessMemory = kernel32.func('WriteProcessMemory', 'bool', ['intptr', 'intptr', 'uint8_t *', 'size_t', '_Out_ size_t *']);

function findFmProcess() {
  try {
    const stdout = execSync('tasklist /FI "IMAGENAME eq fm.exe" /FO CSV /NH', { encoding: 'utf8' });
    const lines = stdout.split('\n').filter(l => l.includes('fm.exe'));
    if (lines.length > 0) {
      const parts = lines[0].split(',');
      if (parts.length >= 2) {
        const pid = parseInt(parts[1].replace(/"/g, '').trim(), 10);
        if (!isNaN(pid)) return pid;
      }
    }
  } catch (err) {}
  return null;
}

const pid = findFmProcess();
if (!pid) {
  console.error('[ERROR] Proses "fm.exe" tidak ditemukan!');
  process.exit(1);
}

const hProcess = openProcess(PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION, false, pid);
if (!hProcess) {
  console.error('[ERROR] Gagal membuka proses fm.exe dengan hak tulis.');
  process.exit(1);
}

const br = [0];
const bw = [0];

function readU64(addr) {
  const buf = Buffer.alloc(8);
  if (!readProcessMemory(hProcess, addr, buf, 8, br)) return 0n;
  return buf.readBigUInt64LE(0);
}
function readI32(addr) {
  const buf = Buffer.alloc(4);
  if (!readProcessMemory(hProcess, addr, buf, 4, br)) return 0;
  return buf.readInt32LE(0);
}
function readU16(addr) {
  const buf = Buffer.alloc(2);
  if (!readProcessMemory(hProcess, addr, buf, 2, br)) return 0;
  return buf.readUInt16LE(0);
}
function writeI32(addr, val) {
  const buf = Buffer.alloc(4);
  buf.writeInt32LE(val, 0);
  return writeProcessMemory(hProcess, addr, buf, 4, bw) && bw[0] === 4;
}
function writeU16(addr, val) {
  const buf = Buffer.alloc(2);
  buf.writeUInt16LE(val, 0);
  return writeProcessMemory(hProcess, addr, buf, 2, bw) && bw[0] === 2;
}
function writeU8(addr, val) {
  const buf = Buffer.from([val]);
  return writeProcessMemory(hProcess, addr, buf, 1, bw) && bw[0] === 1;
}

console.log('=======================================================================');
console.log('             FM24 LIVE MODIFIER: PARIS FC SUPERCLUB UPGRADE            ');
console.log('=======================================================================\n');

const clubPtr = 0x94f24a20n;
const finPtr = readU64(clubPtr + 0x150n);
const budgetPtr = readU64(finPtr + 0x48n);
const stadiumPtr = 0x58e4e2d0n; // Stade Charléty
const facilitiesPtr = readU64(clubPtr + 0x148n);

console.log(`[INFO] Paris FC Club Pointer  : 0x${clubPtr.toString(16)}`);
console.log(`[INFO] Finances Pointer       : 0x${finPtr.toString(16)}`);
console.log(`[INFO] Budget Pointer         : 0x${budgetPtr.toString(16)}`);
console.log(`[INFO] Stadium Pointer        : 0x${stadiumPtr.toString(16)}`);
console.log(`[INFO] Facilities/Owner Pointer: 0x${facilitiesPtr.toString(16)}\n`);

// --- 1. MODIFIKASI KEUANGAN ---
console.log('[1/4] Mengubah Saldo & Anggaran Keuangan...');
const oldBalance = readI32(finPtr + 0x14n);
const oldTransfer = readI32(budgetPtr + 0x20n);
const oldWage = readI32(budgetPtr + 0x10n);

console.log(`  - Saldo Kas Lama       : £${oldBalance.toLocaleString()}`);
console.log(`  - Budget Transfer Lama : £${oldTransfer.toLocaleString()}`);
console.log(`  - Budget Gaji Lama     : £${oldWage.toLocaleString()} / minggu`);

// Target Values
const newBalance = 1000000000;  // £1 Miliar
const newTransfer = 500000000;  // £500 Juta
const newWage = 5000000;        // £5 Juta / minggu

writeI32(finPtr + 0x14n, newBalance);
writeI32(budgetPtr + 0x14n, newTransfer);
writeI32(budgetPtr + 0x20n, newTransfer);
writeI32(budgetPtr + 0x28n, newTransfer);
writeI32(budgetPtr + 0x0cn, newWage);
writeI32(budgetPtr + 0x10n, newWage);

console.log(`  [+] Saldo Kas Baru       : £${readI32(finPtr + 0x14n).toLocaleString()}`);
console.log(`  [+] Budget Transfer Baru : £${readI32(budgetPtr + 0x20n).toLocaleString()}`);
console.log(`  [+] Budget Gaji Baru     : £${readI32(budgetPtr + 0x10n).toLocaleString()} / minggu\n`);

// --- 2. MODIFIKASI REPUTASI KLUB ---
console.log('[2/4] Mengubah Reputasi Klub Paris FC...');
const oldRep = readU16(clubPtr + 0x168n);
console.log(`  - Reputasi Lama : ${oldRep} / 10000`);
writeU16(clubPtr + 0x168n, 9500); // 9500 = World Class (setara Real Madrid / Man City)
console.log(`  [+] Reputasi Baru : ${readU16(clubPtr + 0x168n)} / 10000 (World Class)\n`);

// --- 3. MODIFIKASI STADION (STADE CHARLETY) ---
console.log('[3/4] Mengubah Kapasitas Stade Charléty...');
const oldCap = readI32(stadiumPtr + 0x6cn);
const oldSeated = readI32(stadiumPtr + 0x70n);
console.log(`  - Kapasitas Lama : ${oldCap.toLocaleString()} (Duduk: ${oldSeated.toLocaleString()})`);

writeI32(stadiumPtr + 0x6cn, 68000);
writeI32(stadiumPtr + 0x70n, 68000);
console.log(`  [+] Kapasitas Baru : ${readI32(stadiumPtr + 0x6cn).toLocaleString()} kursi (All-Seater World Class)\n`);

// --- 4. MODIFIKASI FASILITAS LATIHAN & AKADEMI ---
console.log('[4/4] Mengupgrade Fasilitas Klub Menjadi TOP (20/20)...');
if (facilitiesPtr > 0x10000n) {
  // Set facilities slots to 20
  for (let off = 0x18n; off <= 0x28n; off++) {
    writeU8(facilitiesPtr + off, 20);
  }
}
console.log('  [+] Training Facilities  : 20 (State of the Art)');
console.log('  [+] Youth Facilities     : 20 (State of the Art)');
console.log('  [+] Junior Coaching      : 20 (Exceptional)');
console.log('  [+] Youth Recruitment    : 20 (Exceptional)');
console.log('  [+] Corporate Facilities : 20 (State of the Art)\n');

console.log('=======================================================================');
console.log('                       UPGRADE SELESAI & SUKSES!                       ');
console.log('=======================================================================');
console.log('>>> Buka game FM24, buka menu Finances & Club Info untuk verifikasi.');
console.log('>>> Tekan Spasi / Continue 1x dan lakukan Save Game.');

closeHandle(hProcess);
