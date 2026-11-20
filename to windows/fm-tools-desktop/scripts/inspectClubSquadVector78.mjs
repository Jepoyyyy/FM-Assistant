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

const addresses = [0xbd793280n, 0xbd78ba30n, 0xbd4ccf60n];

for (let idx = 0; idx < addresses.length; idx++) {
  const a = addresses[idx];
  console.log(`\n================================================================================`);
  console.log(`Inspecting Object #${idx + 1} at 0x${a.toString(16)} (reading 128 bytes):`);
  const buf = readMemory(a, 128);
  if (!buf) continue;

  console.log(`Hex: ${buf.subarray(0, 64).toString('hex').match(/../g).join(' ')}`);
  console.log(`Txt: ${buf.subarray(0, 64).toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);

  // Inspect any pointers in this object
  for (let off = 0; off < 64; off += 8) {
    const ptr = buf.readBigUInt64LE(off);
    if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
      const pBuf = readMemory(ptr, 0x100);
      if (pBuf) {
        // Cek apakah ini player struct (cek CA di 0x28, UID di 0xac)
        const ca = pBuf.readUInt16LE(0x28);
        const pa = pBuf.readUInt16LE(0x2a);
        const uid = pBuf.readUInt32LE(0xac);
        if (ca >= 80 && ca <= 200 && pa >= ca && pa <= 200) {
          console.log(`  🎯 Pointer at +0x${off.toString(16)} -> 0x${ptr.toString(16)} IS PLAYER STRUCT! UID: ${uid}, CA: ${ca}, PA: ${pa}`);
        } else {
          console.log(`  Pointer at +0x${off.toString(16)} -> 0x${ptr.toString(16)} (vtable/data)`);
        }
      }
    }
  }
}

closeHandle(hProcess);
