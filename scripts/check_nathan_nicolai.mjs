import koffi from 'koffi';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);

const pid = 21248;
const hProcess = openProcess(0x0010 | 0x0400, false, pid);

function readBuf(addr, len) {
  const buf = Buffer.alloc(len);
  const br = [0];
  if (!readProcessMemory(hProcess, addr, buf, len, br)) return null;
  return buf;
}

function readU64(addr) {
  const buf = readBuf(addr, 8);
  return buf ? buf.readBigUInt64LE(0) : 0n;
}

function readU32(addr) {
  const buf = readBuf(addr, 4);
  return buf ? buf.readUInt32LE(0) : 0;
}

function readU16(addr) {
  const buf = readBuf(addr, 2);
  return buf ? buf.readUInt16LE(0) : 0;
}

function readFmString(ptr) {
  if (!ptr || ptr < 0x10000000n || ptr > 0x7fffffffffffn) return '';
  const buf = readBuf(ptr, 96);
  if (!buf) return '';
  const len = buf.readUInt32LE(0);
  if (len > 0 && len < 80) return buf.slice(4, 4 + len).toString('utf8');
  return '';
}

const personPtr = 0xbc898380n;
const playerDataBase = 0xbc898108n;

console.log('Inspecting Nathan Nicolai in live RAM:');
const pBuf = readBuf(personPtr, 0x16c);
const plBuf = readBuf(playerDataBase, 0x458);

const uid = pBuf.readUInt32LE(0x0c);
const ca = plBuf.readUInt16LE(0x200);
const pa = plBuf.readUInt16LE(0x202);

console.log(`UID: ${uid}, CA: ${ca}, PA: ${pa}`);

// Name
const directName = readFmString(pBuf.readBigUInt64LE(0x48));
const first = readFmString(readU64(pBuf.readBigUInt64LE(0x58)));
const last = readFmString(readU64(pBuf.readBigUInt64LE(0x60)));
console.log(`Name: "${first} ${last}" (Direct: "${directName}")`);

// Nationality
const natPtr = pBuf.readBigUInt64LE(0x70);
const nation = readFmString(readU64(natPtr + 0x18n));
console.log(`Nationality: ${nation} (Ptr: 0x${natPtr.toString(16)})`);

// Contract (+0xC8)
const contractPtr = pBuf.readBigUInt64LE(0xc8);
console.log(`Contract Ptr (+0xC8): 0x${contractPtr.toString(16)}`);
if (contractPtr > 0x10000000n) {
  const teamPtr = readU64(contractPtr + 0x10n);
  const clubPtr = readU64(teamPtr + 0x30n);
  const clubName = readFmString(readU64(clubPtr + 0xc0n));
  console.log(`Club: ${clubName} (Club Ptr: 0x${clubPtr.toString(16)})`);
}

// Relations (+0x80)
const sub80 = pBuf.readBigUInt64LE(0x80);
console.log(`Relations Buffer (+0x80): 0x${sub80.toString(16)}`);
if (sub80 > 0x10000000n) {
  const vStart = readU64(sub80);
  const vEnd = readU64(sub80 + 8n);
  const count = Number((vEnd - vStart) / 16n);
  console.log(`Relations Vector: ${count} elements (0x${vStart.toString(16)}..0x${vEnd.toString(16)})`);
  const vBuf = readBuf(vStart, count * 16);
  if (vBuf) {
    for (let s = 0; s < count; s++) {
      const off = s * 16;
      const ptr = vBuf.readBigUInt64LE(off);
      const flags = vBuf.readBigUInt64LE(off + 8);
      const relType = Number((flags >> 16n) & 0xffffn);
      console.log(`  Slot ${s}: ptr=0x${ptr.toString(16)}, flags=0x${flags.toString(16)} (relType=0x${relType.toString(16)})`);
    }
  }
}

closeHandle(hProcess);
