import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');

// In Delphi, the VMT / Method Table:
// Find 4-byte pointer to address (0x400000 + 0x4101cc) = 0x8101cc
const target = Buffer.alloc(4);
target.writeUInt32LE(0x008101cc, 0);

let idx = 0;
while ((idx = buf.indexOf(target, idx)) !== -1) {
  console.log(`Found pointer to LoadFromMemory name at file offset 0x${idx.toString(16)}`);
  // In Delphi Published Methods Table:
  // Each entry is: [UInt16 length] [UInt32 codeAddr] [ShortString name]
  const codeAddr = buf.readUInt32LE(idx - 4);
  console.log(`  Code Address: 0x${codeAddr.toString(16)} (File offset: 0x${(codeAddr - 0x400000).toString(16)})`);
  idx += 4;
}
