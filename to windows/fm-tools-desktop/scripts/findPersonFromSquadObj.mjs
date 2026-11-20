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

const objAddr = 0xbd793280n;
const buf = readMemory(objAddr, 512);

console.log('Scanning all pointers in Object 0xbd793280 for Player / Person struct:');

for (let off = 0; off < 512 - 8; off += 8) {
  const ptr = buf.readBigUInt64LE(off);
  if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
    const target = readMemory(ptr, 0x120);
    if (!target) continue;

    // Check if target is a Person struct (UID at +0xAC, Name at +0xE8)
    const uid = target.readUInt32LE(0xac);
    const ca = target.readUInt16LE(0x28);
    const pa = target.readUInt16LE(0x2a);

    if (uid > 1000 && uid < 2100000000 && ca >= 50 && ca <= 200 && pa >= ca && pa <= 200) {
      const namePtr = target.readBigUInt64LE(0xe8);
      let name = '';
      if (namePtr > 0x10000000n) {
        const nBuf = readMemory(namePtr, 48);
        if (nBuf) {
          const len = nBuf.readUInt32LE(0);
          if (len < 40) name = nBuf.subarray(4, 4 + len).toString('utf8');
        }
      }
      console.log(`🎯 +0x${off.toString(16)} -> 0x${ptr.toString(16)} IS PERSON STRUCT! UID: ${uid} | ${name} | CA: ${ca} | PA: ${pa}`);
    }
  }
}

closeHandle(hProcess);
