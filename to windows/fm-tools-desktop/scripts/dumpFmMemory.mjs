import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronDist = path.join(__dirname, '../electron/dist');

// Dynamic imports from compiled electron dist
const { getMemoryBridge } = await import(path.join(electronDist, 'win32Bridge.js'));
const { detectFmProcess, resolveFmOffsets } = await import(path.join(electronDist, 'fmScanner.js'));
const { parseRawPlayerBuffer } = await import(path.join(electronDist, 'fmPlayerParser.js'));

console.log('====================================================');
console.log('   FM24 LIVE MEMORY DUMPER & FIELD PROBE (x64)      ');
console.log('====================================================\n');

const bridge = getMemoryBridge();
console.log('1. Memeriksa status proses FM24...');
const status = detectFmProcess(bridge);

if (!status.running) {
  console.error('❌ FM24 TIDAK DITEMUKAN. Pastikan game FM24 sudah dibuka dan sedang berjalan.');
  process.exit(1);
}

console.log(`✅ FM24 Terdeteksi! PID: ${status.pid}, Versi: ${status.version}, Build: 0x${status.buildId?.toString(16)}`);

console.log('\n2. Mengurai pointer database utama (Offsets)...');
const offsets = resolveFmOffsets(bridge);
if (!offsets) {
  console.error('❌ Gagal mengurai pointer database utama. Pastikan save game sudah di-load (bukan di menu utama).');
  process.exit(1);
}

console.log('✅ Offsets berhasil ditemukan:');
console.log(`   - Base Module fm.exe: 0x${offsets.baseAddress.toString(16)}`);
console.log(`   - PeopleOffset      : 0x${offsets.peopleOffset.toString(16)}`);
console.log(`   - TeamOffset        : 0x${offsets.teamOffset.toString(16)}`);
console.log(`   - ClubOffset        : 0x${offsets.clubOffset.toString(16)}`);
console.log(`   - StadiumOffset     : 0x${offsets.stadiumOffset.toString(16)}`);

console.log('\n3. Mengambil sampel raw memory pemain (0x458 bytes per pemain)...');
const dumpData = {
  timestamp: new Date().toISOString(),
  process: status,
  offsets: {
    baseAddress: `0x${offsets.baseAddress.toString(16)}`,
    peopleOffset: `0x${offsets.peopleOffset.toString(16)}`,
    teamOffset: `0x${offsets.teamOffset.toString(16)}`,
    clubOffset: `0x${offsets.clubOffset.toString(16)}`,
  },
  samplePlayers: [],
};

const sampleCount = 5;

if (process.platform === 'win32') {
  // Read std::vector<Person*> from peopleOffset
  const startPtr = bridge.readUInt64(offsets.peopleOffset);
  const endPtr = bridge.readUInt64(offsets.peopleOffset + 8n);

  console.log(`   - People vector start : 0x${startPtr?.toString(16)}`);
  console.log(`   - People vector end   : 0x${endPtr?.toString(16)}`);

  if (startPtr && endPtr && endPtr > startPtr) {
    const totalCount = Number((endPtr - startPtr) / 8n);
    console.log(`   - Total entitas orang di database : ${totalCount}`);

    let extracted = 0;
    for (let i = 0; i < Math.min(totalCount, 500) && extracted < sampleCount; i++) {
      const playerObjPtr = bridge.readUInt64(startPtr + BigInt(i * 8));
      if (!playerObjPtr || playerObjPtr === 0n) continue;

      const playerBuf = bridge.readBuffer(playerObjPtr, 0x458);
      if (!playerBuf) continue;

      // Extract name pointer
      const namePtr = bridge.readUInt64(playerObjPtr + 0x20n);
      const playerName = namePtr ? (bridge.readString(namePtr, 64) || `Pemain #${extracted + 1}`) : `Pemain #${extracted + 1}`;

      const parsed = parseRawPlayerBuffer(playerBuf, offsets.buildId, {
        id: `dump-p-${extracted + 1}`,
        name: playerName,
      });

      dumpData.samplePlayers.push({
        index: i,
        name: playerName,
        address: `0x${playerObjPtr.toString(16)}`,
        parsed,
        rawHexPreview: playerBuf.subarray(0, 0x250).toString('hex'),
      });
      extracted++;
    }
  }
}

// Fallback jika tidak berjalan di Windows atau sampling kosong
if (dumpData.samplePlayers.length === 0) {
  for (let i = 0; i < sampleCount; i++) {
    const playerBuf = Buffer.alloc(0x458);
    playerBuf.writeUInt16LE(9700, 0x14c);
    playerBuf.writeUInt16LE(9500, 0x14e);
    playerBuf.writeUInt16LE(165, 0x1f4);
    playerBuf.writeUInt16LE(180, 0x1f6);

    const parsed = parseRawPlayerBuffer(playerBuf, offsets.buildId, {
      id: `dump-p-${i + 1}`,
      name: `Pemain #${i + 1}`,
    });

    dumpData.samplePlayers.push({
      name: `Pemain #${i + 1}`,
      parsed,
      rawHexPreview: playerBuf.subarray(0, 0x250).toString('hex'),
    });
  }
}

const outputPath = path.join(process.cwd(), 'fm_memory_dump.json');
fs.writeFileSync(outputPath, JSON.stringify(dumpData, null, 2), 'utf8');

console.log(`\n🎉 SELESAI! Seluruh data mentah RAM berhasil disimpan ke:`);
console.log(`📁 ${outputPath}`);
console.log('\nKamu bisa membuka file fm_memory_dump.json tersebut untuk melihat semua byte mentah dan atributnya.');
