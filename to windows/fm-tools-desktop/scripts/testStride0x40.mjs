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

const baseSlot = 0x932db208n;
const stride = 0x40; // 64 bytes

console.log('Testing stride 0x40 (64 bytes) across 20 consecutive slots:\n');

for (let i = -5; i <= 15; i++) {
  const slotAddr = baseSlot + BigInt(i * stride);
  const buf = readMemory(slotAddr, stride);
  if (!buf) continue;

  const ptr0 = buf.readBigUInt64LE(0x00);
  const ptr8 = buf.readBigUInt64LE(0x08);
  const val18 = buf.readUInt32LE(0x18);
  const val1c = buf.readUInt32LE(0x1c);
  const val20 = buf.readUInt16LE(0x20);
  const val22 = buf.readUInt16LE(0x22);
  const val24 = buf.readUInt16LE(0x24);

  let pName = 'Invalid Ptr';
  if (ptr0 > 0xa0000000n && ptr0 < 0xd5000000n && (ptr0 & 7n) === 0n) {
    const personBase = ptr0 - 0xa0n;
    const pBuf = readMemory(personBase, 0x100);
    if (pBuf) {
      const namePtr = pBuf.readBigUInt64LE(0xe8);
      if (namePtr > 0x10000000n && namePtr < 0x200000000n) {
        const nBuf = readMemory(namePtr, 48);
        if (nBuf) {
          const len = nBuf.readUInt32LE(0);
          if (len >= 3 && len <= 40) {
            pName = nBuf.subarray(4, 4 + len).toString('utf8');
          }
        }
      }
    }
  }

  const stepStr = String(i).padStart(3);
  const addrStr = '0x' + slotAddr.toString(16);
  const pNameStr = pName.padEnd(28);
  const val1cStr = String(val1c).padEnd(6);
  const val20Str = String(val20).padEnd(4);
  const val22Str = String(val22).padEnd(4);
  const val24Str = String(val24).padEnd(4);
  const ptr8Str = '0x' + ptr8.toString(16);

  console.log(`Slot ${stepStr} (${addrStr}) | ${pNameStr} | +1C: ${val1cStr} | +20: ${val20Str} | +22: ${val22Str} | +24: ${val24Str} | ptr8: ${ptr8Str}`);
}

closeHandle(hProcess);
