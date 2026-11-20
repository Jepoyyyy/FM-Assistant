import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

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

console.log('Searching for active UI screen context for Darwin Nunez...\n');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const uiScreens = [];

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

      const str = buf.toString('latin1');
      let idx = str.indexOf('Darwin');
      while (idx !== -1) {
        // Check if surrounded by UI keywords like 'club', 'team', 'wage', 'contract', 'value'
        const context = str.substring(Math.max(0, idx - 150), Math.min(str.length, idx + 250));
        if (/team|club|wage|salary|appearances|goals|rating|contract/i.test(context)) {
          uiScreens.push({
            addr: '0x' + (base + BigInt(cOff + idx)).toString(16),
            context: context.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim()
          });
        }
        idx = str.indexOf('Darwin', idx + 6);
      }
    }
  }
  addr = base + BigInt(size);
}

closeHandle(hProcess);

console.log('Total UI screen hits containing Darwin:', uiScreens.length);
for (let i = 0; i < Math.min(uiScreens.length, 10); i++) {
  console.log(`\n[Screen #${i+1}] at ${uiScreens[i].addr}:`);
  console.log(`   ${uiScreens[i].context}`);
}
