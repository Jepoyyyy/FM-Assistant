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

const tableBase = 0x7d7d2038n;
const slotSize = 0x50; // 80 bytes
const totalSlots = 35;

console.log('Testing fixed stride 0x50 (80 bytes) from 0x7d7d2038:\n');

for (let i = 0; i < totalSlots; i++) {
  const slotAddr = tableBase + BigInt(i * slotSize);
  const buf = readMemory(slotAddr, slotSize);
  if (!buf) break;

  const uid = buf.readUInt32LE(0);
  let text = '';
  for (let j = 8; j < 32; j++) {
    const len = buf.readUInt32LE(j);
    if (len >= 2 && len <= 20) {
      const s = buf.subarray(j + 4, j + 4 + len).toString('utf8');
      if (/^[A-Za-z\s\.\-'\u00C0-\u017F]+$/.test(s) && buf[j + 4 + len] === 0) {
        text += (text ? ' ' : '') + s;
        j += 4 + len - 1;
      }
    }
  }

  const statsSlice = buf.subarray(0x28, 0x50);
  const u16_list = [];
  const flt_list = [];
  for (let k = 0; k < statsSlice.length - 2; k += 2) {
    const v = statsSlice.readUInt16LE(k);
    if (v > 0 && v < 5000) u16_list.push(v);
  }
  for (let k = 0; k < statsSlice.length - 4; k += 4) {
    const f = statsSlice.readFloatLE(k);
    if (f > 0.05 && f < 10.0) flt_list.push(f.toFixed(2));
  }

  const idxStr = String(i + 1).padStart(2);
  const addrStr = '0x' + slotAddr.toString(16);
  const uidStr = String(uid).padEnd(10);
  const nameStr = (text || 'Unknown').padEnd(25);
  const u16Str = u16_list.join(', ');
  const fltStr = flt_list.join(', ');

  console.log(`Slot #${idxStr} (${addrStr}) | UID: ${uidStr} | ${nameStr} | u16: [${u16Str}] | flt: [${fltStr}]`);
}

closeHandle(hProcess);
