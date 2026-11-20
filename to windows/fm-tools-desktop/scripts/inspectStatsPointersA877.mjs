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

const ptrs = [0x560322ecn, 0xaef0376cn, 0x560321acn, 0xb12f67acn, 0xcbf649d0n];

for (let i = 0; i < ptrs.length; i++) {
  const p = ptrs[i];
  const buf = readMemory(p, 128);
  if (!buf) { console.log('ptr #' + i + ': null'); continue; }

  console.log('--- Pointer #' + (i+1) + ' at 0x' + p.toString(16) + ' ---');
  let ints = [];
  let flts = [];
  let str = '';

  for (let j = 0; j < buf.length - 4; j += 2) {
    const u16 = buf.readUInt16LE(j);
    if (u16 > 0 && u16 < 2000) ints.push('+' + j.toString(16) + ':' + u16);
    if (j % 4 === 0) {
      const f = buf.readFloatLE(j);
      if (f > 0.05 && f < 10.0 && !Number.isNaN(f)) flts.push('+' + j.toString(16) + ':' + f.toFixed(2));
    }
  }

  console.log('  Ints  : ' + ints.slice(0, 10).join(', '));
  console.log('  Floats: ' + flts.slice(0, 8).join(', '));
}

closeHandle(hProcess);
