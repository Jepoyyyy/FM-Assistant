import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

const pid = 23952;
const hProcess = openProcess(0x0410, false, pid);

if (!hProcess) {
  console.error('Gagal membuka handle proses fm.exe');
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

const targetPlayers = [
  { name: 'Ernest Nuamah', uid: 2000156783 },
  { name: 'Enzo Le Fée', uid: 49040114 },
  { name: 'Darwin Núñez', uid: 78090138 },
  { name: 'Rome-Jayden Owusu-Oduro', uid: 2000014080 }
];

console.log('Searching for Career Records Pattern across all players in PID ' + pid + '...\n');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const discoveredPlayerRecords = [];

while (addr < 0x200000000n) {
  const res = virtualQueryEx(hProcess, addr, mbiBuf, 48);
  if (!res) break;

  const base = mbiBuf.readBigUInt64LE(0);
  const size = Number(mbiBuf.readBigUInt64LE(24));
  const state = mbiBuf.readUInt32LE(32);
  const protect = mbiBuf.readUInt32LE(36);

  if (state === 0x1000 && !(protect & 0x100) && (protect & 0x0e) && size >= 64 * 1024 && size <= 32 * 1024 * 1024) {
    const chunkSize = 2 * 1024 * 1024;
    for (let cOff = 0; cOff < size; cOff += chunkSize) {
      const curSize = Math.min(chunkSize, size - cOff);
      const buf = readMemory(base + BigInt(cOff), curSize);
      if (!buf) continue;

      for (let i = 0; i < buf.length - 0x70; i += 4) {
        const u1 = buf.readUInt32LE(i);
        const u2 = buf.readUInt32LE(i + 4);
        const marker = buf[i + 8];

        if (u1 === u2 && marker === 0x09) {
          for (const tp of targetPlayers) {
            if (u1 === tp.uid) {
              const recAddr = base + BigInt(cOff + i);
              const slice = buf.subarray(i, Math.min(buf.length, i + 0x70));
              discoveredPlayerRecords.push({
                player: tp.name,
                uid: tp.uid,
                addr: '0x' + recAddr.toString(16),
                slice
              });
            }
          }
        }
      }
    }
  }
  addr = base + BigInt(size);
}

closeHandle(hProcess);

console.log(`Total Career Record occurrences found: ${discoveredPlayerRecords.length}\n`);

// Group by player
const byPlayer = new Map();
for (const r of discoveredPlayerRecords) {
  if (!byPlayer.has(r.player)) byPlayer.set(r.player, []);
  byPlayer.get(r.player).push(r);
}

for (const [pName, recs] of byPlayer.entries()) {
  console.log(`=== ${pName} (UID: ${recs[0].uid}) -> ${recs.length} records ===`);
  for (let r = 0; r < Math.min(recs.length, 6); r++) {
    const item = recs[r];
    const s = item.slice;
    console.log(`  [Record #${r+1}] at ${item.addr}:`);
    console.log(`     Hex: ${s.subarray(0, 48).toString('hex').match(/../g).join(' ')}`);
    console.log(`     Hex: ${s.subarray(48, 96).toString('hex').match(/../g).join(' ')}`);
  }
  console.log('');
}
