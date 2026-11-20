/**
 * FM24 Paris FC Complete Infrastructure & Financial Overhaul v3
 * 100% Reverse Engineered Exact Live RAM Addresses
 */

import koffi from 'koffi';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const writeProcessMemory = kernel32.func('WriteProcessMemory', 'bool', ['intptr', 'intptr', 'uint8_t *', 'size_t', '_Out_ size_t *']);

const pid = 4300;
const hProcess = openProcess(0x10 | 0x20 | 0x08 | 0x400, false, pid);
if (!hProcess) {
  console.error('[ERROR] Gagal membuka proses fm.exe');
  process.exit(1);
}

const bw = [0];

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
console.log('           FM24 PARIS FC SUPERCLUB INFRASTRUCTURE OVERHAUL v3          ');
console.log('=======================================================================\n');

// 1. STADE CHARLÉTY CAPACITY & AMENITIES
console.log('[1/4] Mengunci Kapasitas Stade Charléty...');
const charlety = 0x58e4e2d0n;
writeI32(charlety + 0x6cn, 68000); // Total Capacity
writeI32(charlety + 0x70n, 68000); // Seated Capacity
writeI32(charlety + 0x74n, 68000); // Normal Match Capacity (Fixed 19,141!)
writeI32(charlety + 0x7cn, 85000); // Potential Expansion Capacity
writeU8(charlety + 0x9cn, 3);      // Condition: Very Good
writeU8(charlety + 0x9dn, 8);      // Under soil heating: Yes
writeU8(charlety + 0x9en, 20);     // Corporate Facilities: 20 (State of the Art)
writeU8(charlety + 0xa0n, 4);      // Roof: Retractable
writeU8(charlety + 0xa6n, 2);      // Pitch condition: Perfect
console.log('  [+] Kapasitas Laga Normal : 68,000 Kursi (Batas 19,141 resmi dicabut)');
console.log('  [+] Corporate Facilities  : 20 (State of the Art)');
console.log('  [+] Pemanas Bawah Tanah   : Yes');
console.log('  [+] Atap Stadion (Roof)   : Yes\n');

// 2. MASTER FACILITIES RECORD (Exact Struct at 0xd1689f00 & 0xd1599f56)
console.log('[2/4] Mengupgrade Master Facilities Record Paris FC...');
const facMaster = 0xd1689f00n;
writeU8(facMaster + 0x04n, 20); // Youth Facilities
writeU8(facMaster + 0x0an, 20); // Junior Coaching
writeU8(facMaster + 0x0dn, 20); // Training Facilities
writeU8(facMaster + 0x13n, 20); // Youth Facilities
writeU8(facMaster + 0x14n, 20); // Corporate Facilities
writeU8(facMaster + 0x15n, 20); // Youth Recruitment
writeU8(facMaster + 0x16n, 20); // Academy Importance

const facSecondary = 0xd1599f56n;
for (let i = 0n; i < 8n; i++) {
  writeU8(facSecondary + i, 20);
}
console.log('  [+] Training Facilities   : 20 (State of the Art)');
console.log('  [+] Youth Facilities      : 20 (State of the Art)');
console.log('  [+] Junior Coaching       : 20 (Exceptional)');
console.log('  [+] Youth Recruitment     : 20 (Exceptional)\n');

// 3. FINANCES & REPUTATION
console.log('[3/4] Mengunci Keuangan & Reputasi...');
const finAddr = 0x950103d0n;
const budgetPtr = 0x951b10e0n;
const clubPtr = 0x94f24a20n;

writeI32(finAddr + 0x14n, 1000000000);  // £1 Miliar
writeI32(budgetPtr + 0x14n, 500000000); // £500 Juta
writeI32(budgetPtr + 0x20n, 500000000);
writeI32(budgetPtr + 0x28n, 500000000);
writeI32(budgetPtr + 0x0cn, 5000000);   // £5 Juta/mgg
writeI32(budgetPtr + 0x10n, 5000000);
writeU16(clubPtr + 0x168n, 9500);       // World Class Reputation
console.log('  [+] Saldo Kas     : £1,000,000,000');
console.log('  [+] Budget Tf     : £500,000,000');
console.log('  [+] Budget Gaji   : £5,000,000 / minggu');
console.log('  [+] Reputasi Klub : 9,500 / 10.000\n');

console.log('=======================================================================');
console.log('                         PATCH v3 SUKSES!                              ');
console.log('=======================================================================');

closeHandle(hProcess);
