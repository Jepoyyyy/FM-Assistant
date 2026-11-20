import koffi from 'koffi';
import fs from 'node:fs';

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

// In PID 23952, Nuamah is at 0x8eb994fc and Enzo is at 0x8eb995a0
const nAddr = 0x8eb994fcn;
const eAddr = 0x8eb995a0n;

console.log('Distance Nuamah to Enzo at 0x8eb994fc: ' + (eAddr - nAddr) + ' bytes (0x' + (eAddr - nAddr).toString(16) + ')');

const buf = readMemory(nAddr, 300);
console.log('Hex dump of Nuamah into Enzo:');
for (let i = 0; i < buf.length; i += 16) {
  const chunk = buf.subarray(i, Math.min(buf.length, i + 16));
  console.log('+' + i.toString(16).padStart(2, '0') + ': ' + chunk.toString('hex').match(/../g).join(' ') + ' |' + chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.') + '|');
}

closeHandle(hProcess);
