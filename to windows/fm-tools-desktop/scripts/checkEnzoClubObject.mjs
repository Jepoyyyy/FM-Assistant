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

const enzoBase = 0xbc871b60n;
const enzoBuf = readMemory(enzoBase, 0x458);
const clubPtr = enzoBuf.readBigUInt64LE(0x1d8);

console.log(`Enzo Club Pointer (+0x1d8): 0x${clubPtr.toString(16)}`);

if (clubPtr > 0x10000000n) {
  const clubBuf = readMemory(clubPtr, 0x1000);
  console.log('Inspecting Club Object for Squad Vectors (20 to 80 elements):');
  for (let off = 0; off < 0x1000 - 16; off += 8) {
    const vStart = clubBuf.readBigUInt64LE(off);
    const vEnd = clubBuf.readBigUInt64LE(off + 8);
    if (vStart > 0x10000000n && vEnd > vStart && (vEnd - vStart) % 8n === 0n) {
      const count = Number((vEnd - vStart) / 8n);
      if (count >= 15 && count <= 80) {
        console.log(`🎯 Ditemukan Squad Vector di Club +0x${off.toString(16)}! Total pemain: ${count}`);

        // Read first 5 players
        for (let i = 0; i < Math.min(count, 5); i++) {
          const pAddr = readMemory(vStart + BigInt(i * 8), 8).readBigUInt64LE(0);
          const pBuf = readMemory(pAddr, 0x100);
          if (pBuf) {
            const uid = pBuf.readUInt32LE(0xac);
            const namePtr = pBuf.readBigUInt64LE(0xe8);
            let name = 'Unknown';
            if (namePtr > 0x10000000n) {
              const nBuf = readMemory(namePtr, 48);
              if (nBuf) {
                const len = nBuf.readUInt32LE(0);
                if (len < 40) name = nBuf.subarray(4, 4 + len).toString('utf8');
              }
            }
            console.log(`   [#${i + 1}] UID: ${uid} | ${name} | Addr: 0x${pAddr.toString(16)}`);
          }
        }
      }
    }
  }
}

closeHandle(hProcess);
