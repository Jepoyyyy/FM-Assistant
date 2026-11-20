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
console.log('Locating Darwin Nunez Person Struct in PID ' + pid + '...');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
let darwinBase = null;

while (addr < 0x200000000n && !darwinBase) {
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

      for (let i = 0; i < buf.length - 0x100; i += 4) {
        if (buf.readUInt32LE(i) === darwinUid) {
          // Check if Person struct (UID at +0xAC or +0x0C)
          for (const testBase of [base + BigInt(cOff + i - 0xac), base + BigInt(cOff + i - 0x0c)]) {
            const pBuf = readMemory(testBase, 0x120);
            if (pBuf) {
              const ca = pBuf.readUInt16LE(0x28);
              const pa = pBuf.readUInt16LE(0x2a);
              if (ca >= 140 && ca <= 200 && pa >= ca && pa <= 200) {
                const namePtr = pBuf.readBigUInt64LE(0xe8);
                if (namePtr > 0x10000000n && namePtr < 0x200000000n) {
                  const nBuf = readMemory(namePtr, 64);
                  if (nBuf) {
                    const len = nBuf.readUInt32LE(0);
                    if (len >= 3 && len <= 40) {
                      const name = nBuf.subarray(4, 4 + len).toString('utf8');
                      if (name.includes('Darwin')) {
                        darwinBase = testBase;
                        console.log('🎯 Found Darwin Person Struct at 0x' + darwinBase.toString(16) + ' | CA: ' + ca + ' | PA: ' + pa + ' | Name: ' + name);
                        break;
                      }
                    }
                  }
                }
              }
            }
          }
          if (darwinBase) break;
        }
      }
      if (darwinBase) break;
    }
  }
  addr = base + BigInt(size);
}

closeHandle(hProcess);
