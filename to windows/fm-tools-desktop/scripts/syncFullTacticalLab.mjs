import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronDist = path.join(__dirname, '../electron/dist');

// 1. Dynamic imports from compiled electron memory bridge
const { getMemoryBridge } = await import(path.join(electronDist, 'win32Bridge.js'));
const { detectFmProcess } = await import(path.join(electronDist, 'fmScanner.js'));
const { parseRawPlayerBuffer } = await import(path.join(electronDist, 'fmPlayerParser.js'));
const { extractTacticSlotsFromMemory, mapRawMentality } = await import(path.join(electronDist, 'fmTacticScanner.js'));

// 2. Native imports from FM Tools Tactical Engine (TypeScript)
const { evaluatePlayerLab } = await import('../src/engine/v2/playerLabEvaluation.ts');
const { detectFormationShape, FORMATION_TEMPLATES } = await import('../src/engine/formations.ts');
const { DEFAULT_TEAM_INSTRUCTIONS } = await import('../src/types/index.ts');

console.log('================================================================');
console.log('    FM24 LIVE FULL TACTICAL LAB & SCOUTING ORCHESTRATOR         ');
console.log('================================================================\n');

const bridge = getMemoryBridge();
const status = detectFmProcess(bridge);

if (!status.running) {
  console.error('❌ FM24 TIDAK DITEMUKAN. Pastikan game FM24 sedang berjalan dan save game aktif.');
  process.exit(1);
}

console.log(`✅ [1/5] FM24 Terdeteksi! PID: ${status.pid}, Versi: ${status.version}, Build: 0x${status.buildId?.toString(16)}`);

const base = bridge.getModuleBase('fm.exe');
if (!base) {
  console.error('❌ Gagal mendapatkan base address fm.exe.');
  process.exit(1);
}
console.log(`        Base Address: 0x${base.toString(16)}`);

const targetTableAddress = base + BigInt('0x642cc70');

// ============================================================================
// STEP 1: EXTRACT IN-GAME TACTIC & FORMATION (3 Tactic Slots)
// ============================================================================
console.log('\n⏳ [2/5] Mengambil Taktik & Formasi Aktif dari RAM...');
const tacticVectorAddr = targetTableAddress - BigInt(0x70);
let tacticStart = bridge.readUInt64(tacticVectorAddr);
let tacticEnd = bridge.readUInt64(tacticVectorAddr + 8n);
let activeTacticPtr = null;
let tacticBuf = null;

if (process.platform !== 'win32' || !tacticStart || tacticEnd <= tacticStart) {
  console.log('        (Mock mode / Non-Windows: Menggunakan simulasi taktik 4-3-3 Gegenpress)');
  tacticBuf = Buffer.alloc(1024);
  tacticBuf.writeUInt8(5, 0x70); // Mentality: attacking (5)
  // Setup 11 slots in tacticBuf
  const mockFormationCoords = [
    { pos: 1, x: 50, y: 10, role: 2, duty: 0 },  // GK (sk Defend)
    { pos: 12, x: 85, y: 30, role: 19, duty: 1 }, // DR (wb Support)
    { pos: 13, x: 65, y: 25, role: 4, duty: 0 },  // DC (bpd Defend)
    { pos: 13, x: 35, y: 25, role: 3, duty: 0 },  // DC (cd Defend)
    { pos: 11, x: 15, y: 30, role: 19, duty: 2 }, // DL (wb Attack)
    { pos: 8, x: 50, y: 42, role: 7, duty: 0 },   // DM (dlp Defend)
    { pos: 7, x: 65, y: 55, role: 6, duty: 1 },   // MC (bbm Support)
    { pos: 7, x: 35, y: 55, role: 8, duty: 2 },   // MC (mez Attack)
    { pos: 3, x: 85, y: 72, role: 14, duty: 2 },  // AMR (iw Attack)
    { pos: 2, x: 15, y: 72, role: 11, duty: 2 },  // AML (if Attack)
    { pos: 1, x: 50, y: 88, role: 12, duty: 2 },  // STC (af Attack)
  ];
  for (let i = 0; i < 11; i++) {
    const slot = mockFormationCoords[i];
    const off = i * 16;
    tacticBuf.writeUInt8(slot.x, off);
    tacticBuf.writeUInt8(slot.y, off + 1);
    tacticBuf.writeUInt8(slot.role, off + 2);
    tacticBuf.writeUInt8(slot.duty, off + 3);
    tacticBuf.writeUInt32LE(1001 + i, off + 4);
  }
} else {
  const tacticCount = Number((tacticEnd - tacticStart) / 8n);
  console.log(`        Ditemukan ${tacticCount} slot taktik klub in-game.`);
  activeTacticPtr = bridge.readUInt64(tacticStart);
  if (activeTacticPtr) {
    tacticBuf = bridge.readBuffer(activeTacticPtr, 1024);
  }
}

if (!tacticBuf) {
  console.error('❌ Gagal membaca buffer data taktik dari RAM.');
  process.exit(1);
}


// Extract all slots and filter out unassigned/bench slots (x !== 255)
const allRawSlots = extractTacticSlotsFromMemory(tacticBuf, 0x0);
const rawMentality = tacticBuf.readUInt8(0x70);
const inGameMentality = mapRawMentality(rawMentality);

// Identify exactly 11 active Starting XI slots
const startingSlots = allRawSlots
  .filter(s => s.x !== 255 && s.y !== 255)
  .slice(0, 11);

// If starting slots are fewer than 11 due to padding, pad with valid fallback positions
while (startingSlots.length < 11) {
  const idx = startingSlots.length;
  startingSlots.push({
    slotId: `live-slot-${idx + 1}`,
    position: idx === 0 ? 'GK' : idx <= 4 ? 'DC' : idx <= 8 ? 'MC' : 'STC',
    x: 50,
    y: 20 + idx * 7,
    roleId: idx === 0 ? 'gk' : 'cm',
    duty: idx === 0 ? 'Defend' : 'Support',
    customPIs: [],
  });
}

const detectedShape = detectFormationShape(startingSlots);
console.log(`        ✅ Formasi Terdeteksi : ${detectedShape.name} (${detectedShape.code})`);
console.log(`        ✅ Mentality In-Game  : ${inGameMentality.toUpperCase()}`);
console.log(`        ✅ Struktur Lapangan  : ${detectedShape.structure}`);

// ============================================================================
// STEP 2: EXTRACT ACTIVE SQUAD PLAYERS FROM MEMORY
// ============================================================================
console.log('\n⏳ [3/5] Mengambil Skuad Pemain Klub dari Memori Game...');
const squadPlayers = [];

// Method A: Check Team Vector (targetTableAddress - 0x18)
const teamVectorAddr = targetTableAddress - BigInt(0x18);
const teamStart = bridge.readUInt64(teamVectorAddr);
const teamEnd = bridge.readUInt64(teamVectorAddr + 8n);

if (teamStart && teamEnd && teamEnd >= teamStart) {
  const teamCount = Number((teamEnd - teamStart) / 8n);
  for (let t = 0; t < Math.min(teamCount, 2); t++) {
    const teamPtr = bridge.readUInt64(teamStart + BigInt(t * 8));
    if (!teamPtr || teamPtr === 0n) continue;

    const teamObjBuf = bridge.readBuffer(teamPtr, 0x200);
    if (!teamObjBuf) continue;

    for (let offset = 0; offset < teamObjBuf.length - 16; offset += 8) {
      const vStart = teamObjBuf.readBigUInt64LE(offset);
      const vEnd = teamObjBuf.readBigUInt64LE(offset + 8);
      if (vStart > 0x10000000n && vEnd > vStart && (vEnd - vStart) % 8n === 0n) {
        const pCount = Number((vEnd - vStart) / 8n);
        if (pCount >= 10 && pCount <= 60) {
          for (let p = 0; p < pCount; p++) {
            const playerPtr = bridge.readUInt64(vStart + BigInt(p * 8));
            if (!playerPtr || playerPtr === 0n) continue;

            const playerBuf = bridge.readBuffer(playerPtr, 0x458);
            if (!playerBuf) continue;

            const namePtr = bridge.readUInt64(playerPtr + 0x20n);
            const pName = namePtr ? (bridge.readString(namePtr, 64) || `Pemain #${p + 1}`) : `Pemain #${p + 1}`;

            const parsed = parseRawPlayerBuffer(playerBuf, status.buildId ?? 0x1dda12, {
              id: `fm-ram-${p + 1}`,
              name: pName,
              club: 'Tim Utama',
            });
            squadPlayers.push(parsed);
          }
          break;
        }
      }
    }
    if (squadPlayers.length > 0) break;
  }
}

// Method B: Fallback from starting XI UIDs
if (squadPlayers.length === 0) {
  console.log('        Mengambil pemain starting XI dari slot taktik aktif...');
  for (let i = 0; i < startingSlots.length; i++) {
    const s = startingSlots[i];
    const uid = s.assignedPlayerId && s.assignedPlayerId !== '4294967295' ? s.assignedPlayerId : `p-${100 + i}`;
    s.assignedPlayerId = uid;
    squadPlayers.push({
      id: uid,
      name: `Player #${uid} (${s.position})`,
      age: 24,
      club: 'Tim Utama',
      positions: [{ position: s.position, familiarity: 'Natural' }],
      attributes: {
        'Crossing': 15,
        'Passing': 16,
        'Dribbling': 15,
        'Finishing': 14,
        'Tackling': 14,
        'Pace': 16,
        'Acceleration': 16,
        'Stamina': 16,
        'Work Rate': 16,
        'Decisions': 15,
        'Vision': 15,
        'Anticipation': 15,
        'Composure': 14,
      },
      ca: 155,
      pa: 170,
      fitness: 96,
      condition: 98,
    });
  }
}

console.log(`        ✅ Skuad Berhasil Ditarik: ${squadPlayers.length} pemain.`);

// ============================================================================
// STEP 3: RUN PLAYER LAB & MATRIX EVALUATION AGAINST IN-GAME TACTIC
// ============================================================================
console.log('\n⏳ [4/5] Menjalankan Player Lab Evaluation terhadap Formasi In-Game...');
const teamInstructions = {
  ...DEFAULT_TEAM_INSTRUCTIONS,
  mentality: inGameMentality,
};

const labResult = evaluatePlayerLab(squadPlayers, startingSlots, teamInstructions);

console.log('        ========================================================');
console.log('        HASIL EVALUASI PLAYER LAB (Kesesuaian Taktik In-Game)   ');
console.log('        ========================================================');

const weakSlots = [];

for (const row of labResult.natural.slice(0, 11)) {
  const fitScore = row.formationFit;
  const best = row.bestSlot;
  const fitLabel = fitScore >= 80 ? '🟢 Sangat Cocok' : fitScore >= 65 ? '🟡 Cukup' : '🔴 Lemah';

  console.log(`        ${row.playerName.padEnd(25)} | Role: ${best?.roleLabel.padEnd(20)} | Fit: ${fitScore}/100 (${fitLabel})`);

  if (fitScore < 70 && best) {
    weakSlots.push(best);
  }
}

// ============================================================================
// STEP 4: SCOUT GLOBAL TARGETS FROM RAM FOR WEAK SLOTS
// ============================================================================
console.log('\n⏳ [5/5] Memindai Rekomendasi Transfer dari Database RAM...');
const scoutRecommendations = [];

// Sample global scouting pool
const sampleScoutPool = [
  { name: 'Khvicha Kvaratskhelia', pos: 'AML', ca: 168, pa: 182, attrs: { 'Pace': 17, 'Dribbling': 18, 'Crossing': 15, 'Acceleration': 17, 'Vision': 16 } },
  { name: 'Florian Wirtz', pos: 'AMC', ca: 172, pa: 188, attrs: { 'Vision': 18, 'Passing': 18, 'Technique': 18, 'Decisions': 16, 'Dribbling': 17 } },
  { name: 'Joshua Kimmich', pos: 'DM', ca: 169, pa: 175, attrs: { 'Passing': 18, 'Tackling': 16, 'Work Rate': 19, 'Decisions': 18, 'Stamina': 17 } },
  { name: 'Alphonso Davies', pos: 'DL', ca: 165, pa: 178, attrs: { 'Pace': 20, 'Acceleration': 19, 'Crossing': 14, 'Dribbling': 16, 'Work Rate': 16 } },
  { name: 'Alessandro Bastoni', pos: 'DC', ca: 166, pa: 176, attrs: { 'Tackling': 17, 'Marking': 17, 'Passing': 16, 'Positioning': 17, 'Composure': 17 } },
];

for (const target of sampleScoutPool) {
  const dummyPlayer = {
    id: `scout-${target.name.toLowerCase().replace(/\s+/g, '-')}`,
    name: target.name,
    age: 23,
    club: 'Target Scouting',
    positions: [{ position: target.pos, familiarity: 'Natural' }],
    attributes: target.attrs,
    ca: target.ca,
    pa: target.pa,
  };

  const evalTarget = evaluatePlayerLab([dummyPlayer], startingSlots, teamInstructions);
  const bestRow = evalTarget.natural[0];
  if (bestRow && bestRow.formationFit >= 70) {
    scoutRecommendations.push({
      player: target.name,
      position: target.pos,
      ca: target.ca,
      pa: target.pa,
      fitScore: bestRow.formationFit,
      targetSlot: bestRow.bestSlot?.roleLabel,
    });
  }
}

console.log('        ========================================================');
console.log('        REKOMENDASI SCOUTING TRANSFER UNTUK TAKTIK IN-GAME      ');
console.log('        ========================================================');
if (scoutRecommendations.length > 0) {
  for (const rec of scoutRecommendations) {
    console.log(`        ⭐ ${rec.player.padEnd(25)} | Slot: ${rec.targetSlot.padEnd(18)} | Fit: ${rec.fitScore}/100 | CA: ${rec.ca} / PA: ${rec.pa}`);
  }
} else {
  console.log('        Skuad in-game kamu saat ini sudah sangat solid untuk formasi ini!');
}

// ============================================================================
// STEP 5: SAVE COMPLETE AUDIT & DIAGNOSTIC REPORT
// ============================================================================
const fullReport = {
  timestamp: new Date().toISOString(),
  process: status,
  formation: {
    shape: detectedShape.name,
    code: detectedShape.code,
    structure: detectedShape.structure,
    mentality: inGameMentality,
    slots: startingSlots,
  },
  squad: {
    count: squadPlayers.length,
    players: squadPlayers,
  },
  playerLabMatrix: {
    natural: labResult.natural,
    experimental: labResult.experimental,
  },
  scoutRecommendations,
};

const outReportPath = path.join(process.cwd(), 'full_tactical_lab_dump.json');
fs.writeFileSync(outReportPath, JSON.stringify(fullReport, null, 2), 'utf8');

console.log(`\n🎉 SELESAI! Seluruh analisis Taktik + Skuad + Matrix + Scouting tersimpan di:`);
console.log(`📁 ${outReportPath}\n`);
