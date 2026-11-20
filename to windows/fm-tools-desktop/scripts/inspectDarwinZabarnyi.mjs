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

const target = 0xcd25a2acn;
const buf = readMemory(target - 64n, 256);

console.log('Hex dump around 0xcd25a2ac (Darwin & Zabarnyi at PSG):\n');
for (let i = 0; i < buf.length; i += 16) {
  const chunk = buf.subarray(i, i + 16);
  const hex = chunk.toString('hex').match(/../g).join(' ');
  const txt = chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.');
  const rel = i - 64;
  console.log((rel >= 0 ? '+' : '') + rel.toString(16).padStart(3, ' ') + ': ' + hex.padEnd(48) + ' |' + txt + '|');
}

closeHandle(hProcess);
