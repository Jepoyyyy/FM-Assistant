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

// Nuamah is at 0xb21c4638, Age = 25 in form.html
// Darwin is at 0xb0d9ae30
const nuamahBuf = readMemory(0xb21c4638n, 0x458);
const darwinBuf = readMemory(0xb0d9ae30n, 0x458);

console.log('Searching for Age offset in Person struct (Nuamah Age = 25):\n');
for (let off = 0; off < 0x200; off++) {
  const nVal = nuamahBuf[off];
  if (nVal === 25) {
    const dVal = darwinBuf[off];
    const offStr = '0x' + off.toString(16);
    console.log('Offset ' + offStr + ': Nuamah = 25 | Darwin = ' + dVal);
  }
}

closeHandle(hProcess);
