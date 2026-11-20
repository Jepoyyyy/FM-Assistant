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

// Hakimi, Fabian Ruiz, Darwin Nunez -> Paris Saint-Germain (PSG)!
console.log('--- Inspecting Paris Saint-Germain (PSG) Squad & Darwin Nunez Stats ---\n');

const squadVectorBase = 0x8ea50800n;
const buf = readMemory(squadVectorBase - 128n, 256);

for (let i = 0; i < buf.length; i += 16) {
  const chunk = buf.subarray(i, i + 16);
  const hex = chunk.toString('hex').match(/../g).join(' ');
  const txt = chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.');
  const rel = i - 128;
  console.log((rel >= 0 ? '+' : '') + rel.toString(16).padStart(3, ' ') + ': ' + hex + ' |' + txt + '|');
}

closeHandle(hProcess);
