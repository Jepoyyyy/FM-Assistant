import koffi from 'koffi';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const pid = 23952;
const hProcess = openProcess(0x0410, false, pid);

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

const statsTargets = [
  { name: 'Darwin Núñez', addr: 0xa8767d18n },
  { name: 'Enzo Le Fée', addr: 0xa876dcf8n },
  { name: 'Julien Duranville', addr: 0xa876f318n },
  { name: 'Rome-Jayden Owusu-Oduro', addr: 0xa876c150n }
];

console.log('================================================================================');
console.log('   MENELUSURI SELURUH RECORD BERULANG (STRIDE 0x1D8) PADA STATS ARRAY DI RAM   ');
console.log('================================================================================\n');

for (const t of statsTargets) {
  console.log(`>>> Pemain: ${t.name} (Base: 0x${t.addr.toString(16)})`);
  for (let recIdx = 0; recIdx < 5; recIdx++) {
    const recAddr = t.addr + BigInt(recIdx * 0x1d8);
    const buf = readMemory(recAddr, 0x1d8);
    if (!buf) break;

    const vtable = buf.readBigUInt64LE(0);
    if (vtable !== 0x145a6c858n) {
      console.log(`    [Record #${recIdx}] Bukan Vtable Stats (0x${vtable.toString(16)}). Array berakhir di sini.`);
      break;
    }

    const mins1 = buf.readUInt16LE(0x0c);
    const mins2 = buf.readUInt16LE(0x10);

    // Read nation / competition strings inside record
    let strList = [];
    for (let off = 0x18; off <= 0x40; off += 8) {
      const p = buf.readBigUInt64LE(off);
      if (p > 0x10000000n && p < 0x200000000n && (p & 3n) === 0n) {
        const sBuf = readMemory(p, 32);
        if (sBuf) {
          const len = sBuf.readUInt32LE(0);
          if (len >= 2 && len <= 30) {
            const s = sBuf.subarray(4, 4 + len).toString('utf8');
            if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(s) && sBuf[4 + len] === 0) {
              strList.push(`+0x${off.toString(16)}:"${s}"`);
            }
          }
        }
      }
    }

    console.log(`    [Record #${recIdx} @ +0x${(recIdx * 0x1d8).toString(16)}] Minutes: ${mins1} / ${mins2} | Strings: [${strList.join(', ')}]`);
  }
  console.log('');
}

closeHandle(hProcess);
