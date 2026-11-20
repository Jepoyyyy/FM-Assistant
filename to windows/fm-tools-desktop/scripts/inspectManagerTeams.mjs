import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const pid = 23912;
const hProcess = openProcess(0x0410, false, pid);

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

const base = 0x140000000n;
const tableBase = base + 0x642cc70n;
const teamVectorAddr = tableBase - 0x18n;

const teamStart = readMemory(teamVectorAddr, 8).readBigUInt64LE(0);
const teamEnd = readMemory(teamVectorAddr + 8n, 8).readBigUInt64LE(0);
const count = Number((teamEnd - teamStart) / 8n);

console.log('Team Vector Count: ' + count + ' teams\n');

for (let t = 0; t < count; t++) {
  const teamPtr = readMemory(teamStart + BigInt(t * 8), 8).readBigUInt64LE(0);
  console.log(`[Team #${t+1}] at 0x${teamPtr.toString(16)}:`);

  // Search inside team object for player squad vector
  const tBuf = readMemory(teamPtr, 0x300);
  for (let off = 0; off < tBuf.length - 16; off += 8) {
    const vStart = tBuf.readBigUInt64LE(off);
    const vEnd = tBuf.readBigUInt64LE(off + 8);
    if (vStart > 0x10000000n && vEnd > vStart && (vEnd - vStart) % 8n === 0n) {
      const pCount = Number((vEnd - vStart) / 8n);
      if (pCount >= 8 && pCount <= 50) {
        console.log(`   Found squad vector at +0x${off.toString(16)}: ${pCount} players`);
        for (let p = 0; p < Math.min(pCount, 10); p++) {
          const pPtr = readMemory(vStart + BigInt(p * 8), 8).readBigUInt64LE(0);
          const pPersonBase = pPtr > 0xa0000000n ? pPtr - 0xa0n : pPtr;
          const pBuf = readMemory(pPersonBase, 0x100);
          if (pBuf) {
            const namePtr = pBuf.readBigUInt64LE(0xe8);
            const nBuf = readMemory(namePtr, 64);
            if (nBuf) {
              const len = nBuf.readUInt32LE(0);
              const name = nBuf.subarray(4, 4 + len).toString('utf8');
              console.log(`      [#${p+1}] ${name}`);
            }
          }
        }
      }
    }
  }
}

closeHandle(hProcess);
