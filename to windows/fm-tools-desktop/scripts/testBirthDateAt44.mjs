import koffi from 'koffi';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const pid = 23912;
const hProcess = openProcess(0x0410, false, pid);

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

const darwinBase = 0xb0d9ae30n;
const nuamahBase = 0xb21c4638n;

for (const [name, pBase] of [['Darwin', darwinBase], ['Nuamah', nuamahBase]]) {
  const b = readMemory(pBase + 0x44n, 8);
  const rawDays = b.readUInt16LE(0);
  const days = rawDays & 0x01ff;
  const year = b.readUInt16LE(2);
  console.log(`${name}: Days = ${days}, Year = ${year} (raw: 0x${b.toString('hex')})`);
}

closeHandle(hProcess);
