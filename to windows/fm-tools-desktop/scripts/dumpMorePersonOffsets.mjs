import fs from 'node:fs';

const fsBuf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');
const target = 0x48a2f8 + 220;
const code = fsBuf.subarray(target, target + 300);
console.log(code.toString('hex').match(/../g).join(' '));
