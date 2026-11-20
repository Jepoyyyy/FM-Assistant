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

const target = 0x8cf32920n;
const buf = readMemory(target, 256);

console.log('Hex dump of Julien Duranville Stats at 0x' + target.toString(16) + ':\n');
for (let i = 0; i < buf.length; i += 16) {
  const chunk = buf.subarray(i, i + 16);
  console.log('+' + i.toString(16).padStart(2, '0') + ': ' + chunk.toString('hex').match(/../g).join(' ') + ' |' + chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.') + '|');
}

closeHandle(hProcess);
