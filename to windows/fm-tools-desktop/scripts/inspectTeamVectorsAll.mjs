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

for (const tAddr of [0xa6adda90n, 0xa82d9250n]) {
  console.log(`\nInspecting Team Object at 0x${tAddr.toString(16)} (reading 0x800 bytes):`);
  const buf = readMemory(tAddr, 0x800);
  if (!buf) continue;

  for (let off = 0; off < 0x800 - 16; off += 8) {
    const vStart = buf.readBigUInt64LE(off);
    const vEnd = buf.readBigUInt64LE(off + 8);
    if (vStart > 0x10000000n && vEnd > vStart && (vEnd - vStart) % 8n === 0n) {
      const count = Number((vEnd - vStart) / 8n);
      if (count > 0 && count < 500) {
        console.log(`  +0x${off.toString(16).padStart(3, '0')}: Vector of ${count} elements (0x${vStart.toString(16)} - 0x${vEnd.toString(16)})`);
      }
    }
  }
}

closeHandle(hProcess);
