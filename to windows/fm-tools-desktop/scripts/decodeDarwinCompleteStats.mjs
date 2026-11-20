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

const statBase = 0x932db208n;
const buf = readMemory(statBase, 0x100);

console.log('================================================================');
console.log('   DARWIN NÚÑEZ REAL STATS AT 0x932db208 (AL-HILAL & URUGUAY)   ');
console.log('================================================================\n');

// 1. Raw integer extraction
const mins = buf.readUInt16LE(0x1c);
const goals = buf.readUInt16LE(0x20);
const assists = buf.readUInt16LE(0x22);
const pom = buf.readUInt16LE(0x24);

console.log(`Minutes Played : ${mins}`);
console.log(`Goals          : ${goals}`);
console.log(`Assists        : ${assists}`);
console.log(`PoM / Cards    : ${pom}`);

// Also inspect 0xe2aa6208 (Career / Season records)
const careerBase = 0xe2aa6208n;
const cBuf = readMemory(careerBase, 0x100);

console.log('\n--- Career History Blocks at 0xe2aa6208 ---');
// Block 1 (at 0x20):
console.log(`Block 1: Mins = ${cBuf.readUInt16LE(0x20)} | CompUID = ${cBuf.readUInt32LE(0x2c)}`);
// Block 2 (at 0x50):
console.log(`Block 2: Mins = ${cBuf.readUInt16LE(0x50)} | Goals = ${cBuf.readUInt32LE(0x5c)}`);
// Block 3 (at 0x80):
console.log(`Block 3: Mins = ${cBuf.readUInt16LE(0x80)} | Apps = ${cBuf.readUInt32LE(0x8c)}`);

closeHandle(hProcess);
