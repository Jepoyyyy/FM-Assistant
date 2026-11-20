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

const darwinUid = 78090138;
console.log('Searching 0x47a00000 to 0x47d00000 for Darwin Nunez records...\n');

const startAddr = 0x47a00000n;
const chunkSize = 2 * 1024 * 1024; // 2MB
const totalSize = 4 * 1024 * 1024; // 4MB

let foundRecords = [];

for (let off = 0; off < totalSize; off += chunkSize) {
  const buf = readMemory(startAddr + BigInt(off), chunkSize);
  if (!buf) continue;

  const str = buf.toString('latin1');
  let idx = 0;
  while ((idx = str.indexOf('Darwin', idx)) !== -1) {
    const absAddr = startAddr + BigInt(off + idx);
    console.log('Found "Darwin" at 0x' + absAddr.toString(16));
    const slice = buf.subarray(Math.max(0, idx - 32), Math.min(buf.length, idx + 128));
    foundRecords.push({ addr: absAddr, slice });
    idx += 6;
  }
}

console.log(`Total "Darwin" matches in this region: ${foundRecords.length}`);
for (const fr of foundRecords) {
  console.log(`\nDump at 0x${fr.addr.toString(16)}:`);
  for (let j = 0; j < fr.slice.length; j += 16) {
    const chunk = fr.slice.subarray(j, j + 16);
    console.log('  +' + j.toString(16).padStart(2, '0') + ': ' + chunk.toString('hex').match(/../g).join(' ') + ' |' + chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.') + '|');
  }
}

closeHandle(hProcess);
