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

const squadVectorBase = 0x8ea50800n;
const buf = readMemory(squadVectorBase, 40 * 8);

console.log('--- Teammates in Darwin Nunez Squad Vector (0x8ea50800) ---\n');

const teammates = [];
for (let i = 0; i < buf.length - 8; i += 8) {
  const pPtr = buf.readBigUInt64LE(i);
  if (pPtr > 0xa0000000n && pPtr < 0xd5000000n && (pPtr & 7n) === 0n) {
    const personBase = pPtr - 0xa0n;
    const pBuf = readMemory(personBase, 0x100);
    if (pBuf) {
      const namePtr = pBuf.readBigUInt64LE(0xe8);
      if (namePtr > 0x10000000n && namePtr < 0x200000000n) {
        const nBuf = readMemory(namePtr, 64);
        if (nBuf) {
          const len = nBuf.readUInt32LE(0);
          if (len >= 3 && len <= 45) {
            const name = nBuf.subarray(4, 4 + len).toString('utf8');
            teammates.push(name);
          }
        }
      }
    }
  }
}

console.log(`Total teammates in this squad: ${teammates.length}`);
for (let i = 0; i < teammates.length; i++) {
  console.log(`  [#${i+1}] ${teammates[i]}`);
}

closeHandle(hProcess);
