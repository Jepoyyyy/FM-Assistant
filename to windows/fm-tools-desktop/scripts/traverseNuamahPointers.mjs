import koffi from 'koffi';
import fs from 'node:fs';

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

const pBase = 0xb21c4638n; // Ernest Nuamah Player Struct
const pBuf = readMemory(pBase, 0x458);

console.log('--- 2-Level Pointer Traversal from Nuamah Player Struct (0x' + pBase.toString(16) + ') ---\n');

let foundHits = [];

// Level 1: Scan all 64-bit pointers in pBuf (0x00 .. 0x458)
for (let off1 = 0; off1 < 0x458 - 8; off1 += 8) {
  const ptr1 = pBuf.readBigUInt64LE(off1);
  if (ptr1 > 0x10000000n && ptr1 < 0x200000000n && (ptr1 & 3n) === 0n) {
    const buf1 = readMemory(ptr1, 512);
    if (!buf1) continue;

    // Check if buf1 directly contains stats
    checkBufferForStats(buf1, `+0x${off1.toString(16)} -> 0x${ptr1.toString(16)}`);

    // Level 2: Scan pointers inside buf1
    for (let off2 = 0; off2 < Math.min(buf1.length - 8, 256); off2 += 8) {
      const ptr2 = buf1.readBigUInt64LE(off2);
      if (ptr2 > 0x10000000n && ptr2 < 0x200000000n && (ptr2 & 3n) === 0n && ptr2 !== ptr1 && ptr2 !== pBase) {
        const buf2 = readMemory(ptr2, 512);
        if (buf2) {
          checkBufferForStats(buf2, `+0x${off1.toString(16)} -> +0x${off2.toString(16)} -> 0x${ptr2.toString(16)}`);
        }
      }
    }
  }
}

function checkBufferForStats(buf, pathStr) {
  let matches = [];
  for (let i = 0; i < buf.length - 4; i += 2) {
    const u16 = buf.readUInt16LE(i);
    const u32 = buf.readUInt32LE(i);
    const flt = buf.readFloatLE(i);

    if (u16 === 3817 || u32 === 3817) matches.push(`mins:3817@+0x${i.toString(16)}`);
    if (u16 === 21 && i > 0x10) matches.push(`gls:21@+0x${i.toString(16)}`);
    if (u16 === 15 && i > 0x10) matches.push(`ast:15@+0x${i.toString(16)}`);
    if (Math.abs(flt - 7.21) < 0.01) matches.push(`rat:7.21@+0x${i.toString(16)}`);
    if (Math.abs(flt - 15.63) < 0.05) matches.push(`xG:15.63@+0x${i.toString(16)}`);
    if (Math.abs(flt - 10.74) < 0.05) matches.push(`xA:10.74@+0x${i.toString(16)}`);
    if (Math.abs(flt - 0.37) < 0.01) matches.push(`xG90:0.37@+0x${i.toString(16)}`);
    if (Math.abs(flt - 0.25) < 0.01) matches.push(`xA90:0.25@+0x${i.toString(16)}`);
  }

  if (matches.length >= 2) {
    console.log(`🎯 HIT at [${pathStr}]:`);
    console.log(`   Matches: ${matches.join(', ')}`);
    foundHits.push({ pathStr, matches });
  }
}

console.log(`\nTotal Hit Paths: ${foundHits.length}`);

closeHandle(hProcess);
