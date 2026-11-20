import koffi from 'koffi';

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

const pBase = 0xb44197c0n;
const pBuf = readMemory(pBase, 0x100);

console.log('Inspecting pointers in Darwin Person Record at 0xb44197c0:\n');

for (let off = 0x20; off < 0x90; off += 8) {
  const ptr = pBuf.readBigUInt64LE(off);
  if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
    const sBuf = readMemory(ptr, 64);
    if (sBuf) {
      const len = sBuf.readUInt32LE(0);
      if (len >= 2 && len <= 45) {
        const str = sBuf.subarray(4, 4 + len).toString('utf8');
        if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && sBuf[4 + len] === 0) {
          console.log('+0x' + off.toString(16) + ' -> "' + str + '" (0x' + ptr.toString(16) + ')');
        }
      }
    }
  }
}

closeHandle(hProcess);
