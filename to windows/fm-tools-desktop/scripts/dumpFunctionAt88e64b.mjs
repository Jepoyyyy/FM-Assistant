import fs from 'node:fs';

const buf = fs.readFileSync('D:/FM/to windows/genie_scout_tools/FMGenieScout.exe');
const targetOffset = 0x48da4b;
const code = buf.subarray(targetOffset - 150, targetOffset + 50);

console.log('Hex code before call to TFMDate.LoadFromMemory:');
for (let i = 0; i < code.length; i += 16) {
  const chunk = code.subarray(i, i + 16);
  console.log('+' + (i - 150).toString(16).padStart(3, ' ') + ': ' + chunk.toString('hex').match(/../g).join(' ') + ' |' + chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.'));
}
