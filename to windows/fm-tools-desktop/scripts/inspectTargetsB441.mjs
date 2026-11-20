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

const targets = [0xcc40c420n, 0xa914e9f8n, 0xa9b7a3b0n, 0xa8777f38n, 0xb43ede20n];

for (const t of targets) {
  const b = readMemory(t, 64);
  if (b) {
    const len = b.readUInt32LE(0);
    const txt = len > 0 && len <= 45 ? b.subarray(4, 4 + len).toString('utf8') : b.toString('latin1').replace(/[^\x20-\x7E]/g, '.');
    console.log('Target 0x' + t.toString(16) + ' -> ' + txt);
  }
}

closeHandle(hProcess);
