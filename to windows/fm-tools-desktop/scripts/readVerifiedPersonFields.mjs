import koffi from 'koffi';
import fs from 'node:fs';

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

const darwinBase = 0xbbe5dea8n;
const buf = readMemory(darwinBase, 0x200);

console.log('--- Reading Verified Person Fields for Darwin Nunez (0xbbe5dea8) ---\n');

// 1. Club Join Date (+0x14C)
const clubDays = buf.readUInt16LE(0x14c) & 0x01ff;
const clubYear = buf.readUInt16LE(0x14e);
console.log(`FClubJoinDate (+0x14C)    : Day = ${clubDays}, Year = ${clubYear}`);

// 2. National Join Date (+0x150)
const natDays = buf.readUInt16LE(0x150) & 0x01ff;
const natYear = buf.readUInt16LE(0x152);
console.log(`FNationalJoinDate (+0x150): Day = ${natDays}, Year = ${natYear}`);

// 3. International Caps & Goals (+0x164, +0x165)
const intApps = buf[0x164];
const intGoals = buf[0x165];
const u21Apps = buf[0x166];
const u21Goals = buf[0x167];

console.log(`International Caps (+0x164) : ${intApps} caps`);
console.log(`International Goals (+0x165): ${intGoals} goals`);
console.log(`U21 Caps / Goals (+0x166)   : ${u21Apps} caps, ${u21Goals} goals`);

closeHandle(hProcess);
