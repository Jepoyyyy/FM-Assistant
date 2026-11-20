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

console.log(`================================================================================`);
console.log(`DUMP LENGKAP 512 BYTES DARI PLAYER OBJECT SKUAD (0x${objAddr.toString(16)})`);
console.log(`================================================================================\n`);

for (let i = 0; i < buf.length; i += 16) {
  const chunk = buf.subarray(i, i + 16);
  console.log(`+0x${i.toString(16).padStart(3, '0')}: ${chunk.toString('hex').match(/../g).join(' ')} | ${chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
}

closeHandle(hProcess);
