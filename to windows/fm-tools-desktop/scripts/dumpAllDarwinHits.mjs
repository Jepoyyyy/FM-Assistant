import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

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

const darwinUid = 78090138;
let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const hits = [];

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

      for (let i = 0; i < buf.length - 64; i += 4) {
        if (buf.readUInt32LE(i) === darwinUid) {
          hits.push({
            addr: '0x' + (base + BigInt(cOff + i)).toString(16),
            rawHex: buf.subarray(i, i + 32).toString('hex').match(/../g).join(' '),
            txt: buf.subarray(i, i + 32).toString('latin1').replace(/[^\x20-\x7E]/g, '.')
          });
        }
      }
    }
  }
  addr = base + BigInt(size);
}

closeHandle(hProcess);

console.log(`All ${hits.length} hits for Darwin UID in PID ${pid}:\n`);
for (let i = 0; i < hits.length; i++) {
  console.log(`[#${String(i+1).padStart(2)}] ${hits[i].addr}: ${hits[i].rawHex} | ${hits[i].txt}`);
}
