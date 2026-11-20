import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const url = 'https://github.com/storytold/figcraft/releases/download/v0.16.0/figcraft-0.16.0-windows-x64-portable.zip';
const targetDir = 'C:\\Users\\ASUS\\AppData\\Local\\Programs\\FigCraft';
const tempZip = path.join(targetDir, 'portable.zip');

if (!fs.existsSync(targetDir)) {
  fs.mkdirSync(targetDir, { recursive: true });
}

console.log('Downloading FigCraft v0.16.0 from:', url);
const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
if (!res.ok) {
  throw new Error(`Failed to download: ${res.status} ${res.statusText}`);
}

const buffer = await res.arrayBuffer();
fs.writeFileSync(tempZip, Buffer.from(buffer));
console.log(`Download finished (${(buffer.byteLength / 1024 / 1024).toFixed(1)} MB). Extracting...`);

execSync(`tar -xf "${tempZip}" -C "${targetDir}"`);
fs.unlinkSync(tempZip);

console.log('Files in FigCraft:');
let items = fs.readdirSync(targetDir);
console.log(items);

// If there is a subfolder, flatten it
if (items.length === 1 && fs.statSync(path.join(targetDir, items[0])).isDirectory()) {
  const sub = path.join(targetDir, items[0]);
  const subItems = fs.readdirSync(sub);
  for (const item of subItems) {
    fs.renameSync(path.join(sub, item), path.join(targetDir, item));
  }
  fs.rmdirSync(sub);
  console.log('Flattened files in FigCraft:');
  console.log(fs.readdirSync(targetDir));
}
