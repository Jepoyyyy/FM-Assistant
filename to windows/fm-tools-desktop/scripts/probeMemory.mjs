import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronDist = path.join(__dirname, '../electron/dist');

// Dynamic imports from compiled electron dist
const { getMemoryBridge } = await import(path.join(electronDist, 'win32Bridge.js'));
const { detectFmProcess, KNOWN_FM24_BUILDS } = await import(path.join(electronDist, 'fmScanner.js'));

console.log('====================================================');
console.log('   FM24 LIVE MEMORY PROBE & DIAGNOSTIC SCANNER      ');
console.log('====================================================\n');

const bridge = getMemoryBridge();
console.log('1. Memeriksa status proses FM24...');
const status = detectFmProcess(bridge);

if (!status.running) {
  console.error('❌ FM24 TIDAK DITEMUKAN. Pastikan game FM24 sedang berjalan.');
  process.exit(1);
}

console.log(`✅ FM24 Terdeteksi! PID: ${status.pid}, Versi: ${status.version}, Build: 0x${status.buildId?.toString(16)}`);

const base = bridge.getModuleBase('fm.exe');
console.log(`Base Address fm.exe: 0x${base?.toString(16)}`);

if (!base) {
  console.error('❌ Gagal mendapatkan base address fm.exe');
  process.exit(1);
}

const buildSpec = status.buildId ? KNOWN_FM24_BUILDS[status.buildId] : null;
const tableRva = buildSpec?.globalTableRva ?? BigInt('0x642cc70');
const targetTableAddress = base + tableRva;
console.log(`Target Global Table RVA: 0x${tableRva.toString(16)}`);
console.log(`Target Absolute Address: 0x${targetTableAddress.toString(16)}`);

// Probe memory at and around targetTableAddress (-0x100 to +0x300)
console.log('\n2. Membaca raw memory di sekitar global table pointer...');
const probeBuffer = bridge.readBuffer(targetTableAddress - BigInt(0x100), 0x400);

const probeResult = {
  timestamp: new Date().toISOString(),
  process: status,
  baseAddress: `0x${base.toString(16)}`,
  targetTableAddress: `0x${targetTableAddress.toString(16)}`,
  bytesRead: probeBuffer ? probeBuffer.length : 0,
  hexDump: probeBuffer ? probeBuffer.toString('hex') : null,
  pointersFound: [],
};

if (probeBuffer) {
  console.log(`✅ Berhasil membaca ${probeBuffer.length} bytes di sekitar global table!`);

  // Scan for 64-bit pointers that fall within FM24 virtual memory range (e.g. > 0x10000000)
  for (let offset = 0; offset < probeBuffer.length - 8; offset += 8) {
    const ptr = probeBuffer.readBigUInt64LE(offset);
    if (ptr > BigInt('0x10000000') && ptr < BigInt('0x7fffffffffff')) {
      const relOffset = offset - 0x100;
      probeResult.pointersFound.push({
        relativeOffset: `0x${relOffset >= 0 ? '+' : ''}${relOffset.toString(16)}`,
        pointerValue: `0x${ptr.toString(16)}`,
      });
    }
  }

  console.log(`Ditemukan ${probeResult.pointersFound.length} calon pointer valid di area ini.`);
  console.log(probeResult.pointersFound.slice(0, 10));
} else {
  console.error('❌ Gagal membaca memori di alamat target.');
}

const outputPath = path.join(process.cwd(), 'probe_result.json');
fs.writeFileSync(outputPath, JSON.stringify(probeResult, null, 2), 'utf8');
console.log(`\n📁 Hasil probe lengkap disimpan ke: ${outputPath}`);
console.log('Kirimkan file probe_result.json ini agar kita bisa mengunci pointer database yang tepat!');
