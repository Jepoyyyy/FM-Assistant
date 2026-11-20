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

const matchObjAddr = 0xaec6b76cn;
const buf = readMemory(matchObjAddr, 128);

console.log(`Inspecting Match Object at 0x${matchObjAddr.toString(16)}:`);
if (buf) {
  console.log(`Hex: ${buf.subarray(0, 64).toString('hex').match(/../g).join(' ')}`);
  console.log(`Txt: ${buf.subarray(0, 64).toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);

  // Check strings
  for (let off = 0; off < 64; off += 8) {
    const p = buf.readBigUInt64LE(off);
    if (p > 0x10000000n && p < 0x200000000n && (p & 3n) === 0n) {
      const sBuf = readMemory(p, 48);
      if (sBuf) {
        const len = sBuf.readUInt32LE(0);
        if (len >= 2 && len <= 40) {
          const s = sBuf.subarray(4, 4 + len).toString('utf8');
          if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(s) && sBuf[4 + len] === 0) {
            console.log(`  +0x${off.toString(16)} -> "${s}" (0x${p.toString(16)})`);
          }
        }
      }
    }
  }
}

closeHandle(hProcess);
