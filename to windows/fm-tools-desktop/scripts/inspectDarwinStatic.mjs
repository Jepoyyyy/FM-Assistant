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

const darwinBase = 0xb0d9ae30n;
const pBuf = readMemory(darwinBase, 0x458);

console.log('================================================================');
console.log('   DARWIN NÚÑEZ LIVE STATIC PROFILE & ATTRIBUTES (0xb0d9ae30)   ');
console.log('================================================================\n');

// 1. UID
const uid = pBuf.readUInt32LE(0xac);
console.log(`UID: ${uid} (0x${uid.toString(16)})`);

// 2. Name
const namePtr = pBuf.readBigUInt64LE(0xe8);
const nBuf = readMemory(namePtr, 64);
const nLen = nBuf.readUInt32LE(0);
const fullName = nBuf.subarray(4, 4 + nLen).toString('utf8');
console.log(`Full Name: ${fullName}`);

// 3. CA, PA, Condition, Fitness
const ca = pBuf.readUInt16LE(0x28);
const pa = pBuf.readUInt16LE(0x2a);
const cond = pBuf.readUInt16LE(0x26);
const fit = pBuf.readUInt16LE(0x14e);
console.log(`CA / PA: ${ca} / ${pa}`);
console.log(`Condition: ${(cond / 100).toFixed(0)}% | Match Fitness: ${(fit / 100).toFixed(0)}%`);

// 4. Preferred foot
const leftFoot = Math.round(pBuf[0x40 + 23] / 5);
const rightFoot = Math.round(pBuf[0x40 + 24] / 5);
let footStr = 'Right Only';
if (rightFoot >= 18 && leftFoot >= 14) footStr = 'Either';
else if (rightFoot >= 18 && leftFoot >= 10) footStr = 'Right';
else if (rightFoot >= 18) footStr = 'Right Only';
else if (leftFoot >= 18 && rightFoot >= 10) footStr = 'Left';
else if (leftFoot >= 18) footStr = 'Left Only';
console.log(`Preferred Foot: ${footStr} (Right: ${rightFoot}, Left: ${leftFoot})`);

// 5. Positions
const POS_NAMES = ['GK', 'SW', 'DL', 'DC', 'DR', 'WBL', 'WBR', 'DM', 'ML', 'MC', 'MR', 'AML', 'AMC', 'AMR', 'STC'];
const naturalPositions = [];
for (let p = 0; p < 15; p++) {
  const score = pBuf.readUInt8(0x30 + p);
  if (score >= 18) naturalPositions.push(`${POS_NAMES[p]} (Natural)`);
  else if (score >= 14) naturalPositions.push(`${POS_NAMES[p]} (Accomplished)`);
}
console.log(`Positions: ${naturalPositions.join(', ')}`);

// 6. 36 Attributes
const ATTR_NAMES = [
  'Crossing', 'Dribbling', 'Finishing', 'Heading', 'Long Shots',
  'Marking', 'Off The Ball', 'Passing', 'Penalty Taking', 'Tackling',
  'Vision', 'Handling', 'Aerial Reach', 'Command Of Area', 'Communication',
  'Kicking', 'Throwing', 'Anticipation', 'Decisions', 'One On Ones',
  'Positioning', 'Reflexes', 'First Touch', 'Technique', 'Left Foot',
  'Right Foot', 'Flair', 'Corners', 'Teamwork', 'Work Rate',
  'Long Throws', 'Eccentricity', 'Rushing Out', 'Tendency To Punch', 'Acceleration',
  'Free Kick Taking', 'Strength', 'Stamina', 'Pace', 'Jumping Reach',
  'Leadership', 'Dirtiness', 'Balance', 'Bravery', 'Consistency'
];

console.log('\n--- 36 FM Player Attributes (1-20 Scale) ---');
for (let a = 0; a < ATTR_NAMES.length; a++) {
  const raw = pBuf[0x40 + a];
  const val = Math.max(1, Math.min(20, Math.round(raw / 5)));
  console.log(`  ${ATTR_NAMES[a].padEnd(20)}: ${val} (raw: ${raw})`);
}

closeHandle(hProcess);
