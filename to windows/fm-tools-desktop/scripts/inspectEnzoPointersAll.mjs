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

const p = { name: 'Enzo Le Fée', base: 0xbc871b60n };
const buf = readMemory(p.base, 0x458);

console.log('Inspecting all 64-bit pointers in Enzo struct (0xbc871b60):\n');

for (let off = 0; off < 0x458 - 8; off += 8) {
  const ptr = buf.readBigUInt64LE(off);
  if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
    const sBuf = readMemory(ptr, 64);
    let desc = '';
    if (sBuf) {
      const len = sBuf.readUInt32LE(0);
      if (len >= 2 && len <= 40) {
        const str = sBuf.subarray(4, 4 + len).toString('utf8');
        if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && sBuf[4 + len] === 0) {
          desc = `-> String: "${str}"`;
        }
      }
    }
    console.log(`+0x${off.toString(16).padStart(3, '0')}: 0x${ptr.toString(16).padEnd(16)} ${desc}`);
  }
}

closeHandle(hProcess);
