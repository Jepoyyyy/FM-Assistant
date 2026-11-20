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

const baseAddress = 0x140000000n;
const globalTableRva = 0x642cc70n;
const tableBase = baseAddress + globalTableRva;

console.log(`Global Table Base: 0x${tableBase.toString(16)}`);

// People Database Entry: tableBase + 0xb0
const peopleEntryAddress = tableBase + 0xb0n;
const pEntBuf = readMemory(peopleEntryAddress, 4);
const peopleRva = pEntBuf ? pEntBuf.readUInt32LE(0) : 0;
console.log(`People RVA: 0x${peopleRva.toString(16)}`);

const vectorPtrAddress = baseAddress + BigInt(peopleRva) + 0x80n;
const vBuf = readMemory(vectorPtrAddress, 24);
if (vBuf) {
  const vStart = vBuf.readBigUInt64LE(0);
  const vEnd = vBuf.readBigUInt64LE(8);
  const count = Number((vEnd - vStart) / 8n);
  console.log(`Player Vector: 0x${vStart.toString(16)} to 0x${vEnd.toString(16)} (${count} players)`);
}

closeHandle(hProcess);
