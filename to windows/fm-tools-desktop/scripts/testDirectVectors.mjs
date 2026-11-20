import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronDist = path.join(__dirname, '../electron/dist');

// Dynamic imports from compiled electron dist
const { getMemoryBridge } = await import(path.join(electronDist, 'win32Bridge.js'));
const { detectFmProcess } = await import(path.join(electronDist, 'fmScanner.js'));
const { parseRawPlayerBuffer } = await import(path.join(electronDist, 'fmPlayerParser.js'));
const { extractTacticSlotsFromMemory, mapRawMentality } = await import(path.join(electronDist, 'fmTacticScanner.js'));

console.log('====================================================');
console.log('   FM24 DIRECT VECTOR DUMPER & SQUAD PROBE (v4)     ');
console.log('====================================================\n');

const bridge = getMemoryBridge();
const status = detectFmProcess(bridge);

if (!status.running) {
  console.error('❌ FM24 TIDAK DITEMUKAN. Jalankan game FM24 terlebih dahulu.');
  process.exit(1);
}

console.log(`✅ FM24 Terdeteksi! PID: ${status.pid}, Versi: ${status.version}, Build: 0x${status.buildId?.toString(16)}`);

const base = bridge.getModuleBase('fm.exe');
console.log(`Base Address fm.exe: 0x${base?.toString(16)}\n`);

if (!base) {
  console.error('❌ Base address fm.exe null');
  process.exit(1);
}

const targetTableAddress = base + BigInt('0x642cc70');

const liveResults = {
  timestamp: new Date().toISOString(),
  process: status,
  tactics: [],
  teamVectors: [],
  squadPlayers: [],
};

// 1. DUMP ACTIVE TACTICS FROM VECTOR AT targetTableAddress - 0x70
console.log('1. Membaca Taktik Aktif dari Tactic Vector (Rel -0x70)...');
const tacticVectorAddr = targetTableAddress - BigInt(0x70);
const tacticStart = bridge.readUInt64(tacticVectorAddr);
const tacticEnd = bridge.readUInt64(tacticVectorAddr + 8n);

console.log(`   - Tactic Vector Start : 0x${tacticStart?.toString(16)}`);
console.log(`   - Tactic Vector End   : 0x${tacticEnd?.toString(16)}`);

if (tacticStart && tacticEnd && tacticEnd >= tacticStart) {
  const tacticCount = Number((tacticEnd - tacticStart) / 8n);
  console.log(`   - Ditemukan ${tacticCount} slot taktik klub!`);

  for (let i = 0; i < Math.min(tacticCount, 3); i++) {
    const tacticObjPtr = bridge.readUInt64(tacticStart + BigInt(i * 8));
    if (!tacticObjPtr || tacticObjPtr === 0n) continue;

    console.log(`\n   [Taktik #${i + 1}] Objek di Alamat 0x${tacticObjPtr.toString(16)}:`);
    const tacticBuf = bridge.readBuffer(tacticObjPtr, 1024);
    if (!tacticBuf) continue;

    const slots = extractTacticSlotsFromMemory(tacticBuf, 0x0);
    const rawMentality = tacticBuf.readUInt8(0x70);
    const mentality = mapRawMentality(rawMentality);

    console.log(`      Mentality: ${mentality} (raw: ${rawMentality})`);
    console.log(`      Total Slots: ${slots.length}`);

    // Print starting XI slots
    const activeSlots = slots.filter(s => s.assignedPlayerId && s.assignedPlayerId !== '4294967295');
    console.log(`      Pemain Starting Terpasang: ${activeSlots.length} pemain`);
    for (const s of activeSlots) {
      console.log(`         Slot ${s.slotId}: Pos ${s.position}, Role ${s.roleId}, Duty ${s.duty}, Player UID: ${s.assignedPlayerId}`);
    }

    liveResults.tactics.push({
      slotNumber: i + 1,
      address: `0x${tacticObjPtr.toString(16)}`,
      mentality,
      slots,
      activeAssignedPlayers: activeSlots,
    });
  }
}

// 2. DUMP TEAMS & SQUAD PLAYERS FROM VECTOR AT targetTableAddress - 0x18
console.log('\n2. Membaca Skuad Pemain dari Team Vector (Rel -0x18)...');
const teamVectorAddr = targetTableAddress - BigInt(0x18);
const teamStart = bridge.readUInt64(teamVectorAddr);
const teamEnd = bridge.readUInt64(teamVectorAddr + 8n);

console.log(`   - Team Vector Start : 0x${teamStart?.toString(16)}`);
console.log(`   - Team Vector End   : 0x${teamEnd?.toString(16)}`);

if (teamStart && teamEnd && teamEnd >= teamStart) {
  const teamCount = Number((teamEnd - teamStart) / 8n);
  console.log(`   - Total Tim Terdaftar: ${teamCount}`);

  for (let t = 0; t < Math.min(teamCount, 2); t++) {
    const teamPtr = bridge.readUInt64(teamStart + BigInt(t * 8));
    if (!teamPtr || teamPtr === 0n) continue;

    console.log(`\n   [Tim #${t + 1}] Memeriksa struktur tim di 0x${teamPtr.toString(16)}...`);

    // Scan team object for inner player vector (pointers array of players)
    const teamObjBuf = bridge.readBuffer(teamPtr, 0x200);
    if (!teamObjBuf) continue;

    // Scan for vector triples inside the team object
    for (let offset = 0; offset < teamObjBuf.length - 16; offset += 8) {
      const vStart = teamObjBuf.readBigUInt64LE(offset);
      const vEnd = teamObjBuf.readBigUInt64LE(offset + 8);
      if (vStart > 0x10000000n && vEnd > vStart && (vEnd - vStart) % 8n === 0n) {
        const pCount = Number((vEnd - vStart) / 8n);
        if (pCount >= 10 && pCount <= 60) {
          console.log(`      🎯 Ditemukan Skuad Pemain di offset +0x${offset.toString(16)}! Total pemain: ${pCount}`);

          for (let p = 0; p < Math.min(pCount, 15); p++) {
            const playerPtr = bridge.readUInt64(vStart + BigInt(p * 8));
            if (!playerPtr || playerPtr === 0n) continue;

            const playerBuf = bridge.readBuffer(playerPtr, 0x458);
            if (!playerBuf) continue;

            const namePtr = bridge.readUInt64(playerPtr + 0x20n);
            const pName = namePtr ? (bridge.readString(namePtr, 64) || `Pemain #${p + 1}`) : `Pemain #${p + 1}`;

            const parsed = parseRawPlayerBuffer(playerBuf, status.buildId ?? 0x1dda12, {
              id: `fm-ram-${p + 1}`,
              name: pName,
            });

            console.log(`         [#${p + 1}] ${pName} - CA: ${parsed.ca}, PA: ${parsed.pa}, Cond: ${parsed.condition}%`);
            liveResults.squadPlayers.push(parsed);
          }
          break;
        }
      }
    }
  }
}

const outputPath = path.join(process.cwd(), 'live_probe_v4.json');
fs.writeFileSync(outputPath, JSON.stringify(liveResults, null, 2), 'utf8');

console.log(`\n🎉 SELESAI! Data berhasil disimpan ke:`);
console.log(`📁 ${outputPath}`);
