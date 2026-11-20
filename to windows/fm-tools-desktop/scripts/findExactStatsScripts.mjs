import fs from 'node:fs';

const files = fs.readdirSync('D:/FM/to windows/fm-tools-desktop/scripts');
for (const f of files) {
  if (f.includes('Darwin') || f.includes('Career') || f.includes('Exact')) {
    const content = fs.readFileSync('D:/FM/to windows/fm-tools-desktop/scripts/' + f, 'utf8');
    if (content.includes('0x932db200') || content.includes('0xaa7255f0')) {
      console.log(`File ${f} contains the addresses!`);
    }
  }
}
