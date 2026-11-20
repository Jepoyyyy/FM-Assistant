import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronDist = path.join(__dirname, '../electron/dist');

const { getMemoryBridge } = await import(path.join(electronDist, 'win32Bridge.js'));
const { detectFmProcess } = await import(path.join(electronDist, 'fmScanner.js'));
const { parseRawPlayerBuffer } = await import(path.join(electronDist, 'fmPlayerParser.js'));

const bridge = getMemoryBridge();
const status = detectFmProcess(bridge);

if (!status.running) {
  console.error('❌ FM24 TIDAK DITEMUKAN.');
  process.exit(1);
}

const base = bridge.getModuleBase('fm.exe');
const targetTableAddress = base + BigInt('0x642cc70');

console.log('Membaca Tim & Skuad dari targetTableAddress - 0x18:');
const teamVectorAddr = targetTableAddress - BigInt(0x18);
const teamStart = bridge.readUInt64(teamVectorAddr);
const teamEnd = bridge.readUInt64(teamVectorAddr + 8n);

if (teamStart && teamEnd && teamEnd >= teamStart) {
  const teamCount = Number((teamEnd - teamStart) / 8n);
  console.log(`Total Tim: ${teamCount}`);

  for (let t = 0; t < Math.min(teamCount, 3); t++) {
    const teamPtr = bridge.readUInt64(teamStart + BigInt(t * 8));
    if (!teamPtr || teamPtr === 0n) continue;

    console.log(`\nTim #${t + 1} di 0x${teamPtr.toString(16)}:`);
    const teamObjBuf = bridge.readBuffer(teamPtr, 0x400);
    if (!teamObjBuf) continue;

    for (let offset = 0; offset < teamObjBuf.length - 16; offset += 8) {
      const vStart = teamObjBuf.readBigUInt64LE(offset);
      const vEnd = teamObjBuf.readBigUInt64LE(offset + 8);
      if (vStart > 0x10000000n && vEnd > vStart && (vEnd - vStart) % 8n === 0n) {
        const pCount = Number((vEnd - vStart) / 8n);
        if (pCount >= 10 && pCount <= 60) {
          console.log(`  🎯 Ditemukan Squad Vector di Team +0x${offset.toString(16)} (${pCount} pemain): 0x${vStart.toString(16)}`);

          for (let p = 0; p < Math.min(pCount, 5); p++) {
            const playerPtr = bridge.readUInt64(vStart + BigInt(p * 8));
            if (!playerPtr) continue;

            const pBuf = bridge.readBuffer(playerPtr, 0x458);
            if (!pBuf) continue;

            const uid = pBuf.readUInt32LE(0xac);
            const ca = pBuf.readUInt16LE(0x28);
            const pa = pBuf.readUInt16LE(0x2a);

            // Cek nama
            const namePtr = pBuf.readBigUInt64LE(0x20) || pBuf.readBigUInt64LE(0xe8);
            let name = `Player #${p + 1}`;
            if (namePtr && namePtr > 0x10000000n) {
              name = bridge.readString(namePtr, 64) || name;
            }

            console.log(`     [#${p + 1}] UID: ${uid} | ${name} | CA: ${ca} | PA: ${pa} | Addr: 0x${playerPtr.toString(16)}`);
          }
          break;
        }
      }
    }
  }
}
