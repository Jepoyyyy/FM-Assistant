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

const clubCompPtr = 0xa6be6458n;
const buf = readMemory(clubCompPtr, 256);

console.log('Hex dump of Club/Comp at 0x' + clubCompPtr.toString(16) + ':\n');
for (let i = 0; i < buf.length; i += 16) {
  const chunk = buf.subarray(i, i + 16);
  const hex = chunk.toString('hex').match(/../g).join(' ');
  const txt = chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.');
  console.log('+' + i.toString(16).padStart(2, '0') + ': ' + hex.padEnd(48) + ' |' + txt + '|');
}

// Find any strings referenced in this struct
let strings = [];
for (let i = 0; i < buf.length - 8; i += 8) {
  const p = buf.readBigUInt64LE(i);
  if (p > 0x10000000n && p < 0x200000000n && (p & 3n) === 0n) {
    const sBuf = readMemory(p, 48);
    if (sBuf) {
      const len = sBuf.readUInt32LE(0);
      if (len >= 2 && len <= 35) {
        const str = sBuf.subarray(4, 4 + len).toString('utf8');
        if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && sBuf[4 + len] === 0) {
          strings.push(str);
        }
      }
    }
  }
}

console.log('\nStrings found:', [...new Set(strings)].join(' | '));

closeHandle(hProcess);
