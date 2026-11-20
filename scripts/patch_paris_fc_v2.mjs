/**
 * FM24 Paris FC Complete Overhaul v2
 * Updates:
 * - Stade Charléty Normal Match Capacity (fixes 19,141 -> 68,000)
 * - Stadium Heating, Roof, Condition -> Top
 * - Corporate Facilities -> 20 (State of the Art)
 * - Training Ground ADP -> 20 (State of the Art Training Facilities)
 * - Youth Ground Déjerine -> 20 (State of the Art Youth Facilities)
 * - Club Finances: £1,000,000,000 Balance, £500,000,000 Transfer Budget, £5,000,000 / wk Wage
 */

import koffi from 'koffi';
import { execSync } from 'child_process';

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

const br = [0];
const bw = [0];

function writeI32(addr, val) {
  const buf = Buffer.alloc(4);
  buf.writeInt32LE(val, 0);
  return writeProcessMemory(hProcess, addr, buf, 4, bw) && bw[0] === 4;
}
function writeU8(addr, val) {
  const buf = Buffer.from([val]);
  return writeProcessMemory(hProcess, addr, buf, 1, bw) && bw[0] === 1;
}

const charlety = 0x58e4e2d0n;
const adpTraining = 0x5913d2f0n;
const dejerineYouth = 0x58e06810n;
const finAddr = 0x950103d0n;
const budgetPtr = 0x951b10e0n;
const clubPtr = 0x94f24a20n;

console.log('=======================================================================');
console.log('             FM24 PARIS FC COMPLETE FACILITIES & STADIUM               ');
console.log('=======================================================================\n');

// 1. STADE CHARLÉTY CAPACITY OVERHAUL
console.log('[1/4] Memperbarui Kapasitas Stade Charléty...');
writeI32(charlety + 0x6cn, 68000); // Total Capacity
writeI32(charlety + 0x70n, 68000); // Seated Capacity
writeI32(charlety + 0x74n, 68000); // Normal Match Capacity (Fix 19,141!)
writeI32(charlety + 0x7cn, 85000); // Potential Expansion Capacity

// Stadium Features (Roof, Heating, Condition, Corporate)
writeU8(charlety + 0x9cn, 3);   // Condition: Very Good
writeU8(charlety + 0x9dn, 8);   // Under soil heating: Yes
writeU8(charlety + 0x9en, 20);  // Corporate Facilities: 20 (State of the art)
writeU8(charlety + 0xa0n, 4);   // Roof: Retractable / Covered
writeU8(charlety + 0xa6n, 2);   // Surface Condition: Perfect
console.log('  [+] Kapasitas Laga Normal : 68,000 (tidak ada lagi 19,141)');
console.log('  [+] Under Soil Heating    : Yes');
console.log('  [+] Roof                  : Yes');
console.log('  [+] Corporate Facilities  : 20 (State of the Art)\n');

// 2. TRAINING GROUND ADP OVERHAUL
console.log('[2/4] Mengupgrade Training Ground (Groupe ADP)...');
writeU8(adpTraining + 0x6dn, 20); // Training Facilities: 20
writeU8(adpTraining + 0x79n, 20);
writeU8(adpTraining + 0x9en, 20);
writeU8(adpTraining + 0xbcn, 20);
writeU8(adpTraining + 0xc0n, 20);
console.log('  [+] Training Facilities : 20 (State of the Art)\n');

// 3. YOUTH GROUND DÉJERINE OVERHAUL
console.log('[3/4] Mengupgrade Youth Ground (Stade Déjerine)...');
writeU8(dejerineYouth + 0x6dn, 20); // Youth Facilities: 20
writeU8(dejerineYouth + 0x79n, 20);
writeU8(dejerineYouth + 0x9en, 20);
writeU8(dejerineYouth + 0xbcn, 20);
writeU8(dejerineYouth + 0xc0n, 20);
console.log('  [+] Youth Facilities    : 20 (State of the Art)\n');

// 4. FINANCES & BUDGET RE-VERIFY
console.log('[4/4] Memastikan Keuangan Tetap Terkunci TOP...');
writeI32(finAddr + 0x14n, 1000000000); // £1 Miliar
writeI32(budgetPtr + 0x14n, 500000000);
writeI32(budgetPtr + 0x20n, 500000000);
writeI32(budgetPtr + 0x28n, 500000000);
writeI32(budgetPtr + 0x0cn, 5000000);
writeI32(budgetPtr + 0x10n, 5000000);
console.log('  [+] Saldo Kas    : £1,000,000,000');
console.log('  [+] Budget Tf    : £500,000,000');
console.log('  [+] Budget Gaji  : £5,000,000 / minggu\n');

console.log('=======================================================================');
console.log('                SELESAI! BUKA KEMBALI LAYAR DI FM24                    ');
console.log('=======================================================================');

closeHandle(hProcess);
