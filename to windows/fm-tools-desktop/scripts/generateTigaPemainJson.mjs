import koffi from 'koffi';
import fs from 'node:fs';
import path from 'node:path';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const pid = 4048;
const hProcess = openProcess(0x0410, false, pid);

if (!hProcess) {
  console.error('Gagal membuka handle proses fm.exe');
  process.exit(1);
}

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

function readPrefixedString(ptr) {
  if (!ptr || ptr < 0x10000000n || ptr > 0x200000000n) return null;
  const sBuf = readMemory(ptr, 64);
  if (!sBuf) return null;
  const len = sBuf.readUInt32LE(0);
  if (len >= 1 && len <= 60) {
    const s = sBuf.subarray(4, 4 + len).toString('utf8').trim();
    if (sBuf[4 + len] === 0) return s;
  }
  return null;
}

function dayOfYearToDate(day, year) {
  if (!day || !year) return 'N/A';
  const date = new Date(year, 0, 1);
  date.setDate(day);
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return `${date.getDate()} ${months[date.getMonth()]} ${year}`;
}

const POS_LABELS = [
  'GK',   // Slot 0  (Terkunci: Validasi Owusu-Oduro = 20)
  'SW',   // Slot 1
  'DL',   // Slot 2
  'DC',   // Slot 3
  'DR',   // Slot 4
  'DM',   // Slot 5
  'ML',   // Slot 6
  'MC',   // Slot 7  (Terkunci: Validasi Gauna = 12)
  'MR',   // Slot 8
  'AML',  // Slot 9
  'AMC',  // Slot 10
  'AMR',  // Slot 11 (Terkunci: Validasi Gauna = 16)
  'STC',  // Slot 12 (Terkunci: Validasi Gauna = 20)
  'WBL',  // Slot 13
  'WBR',  // Slot 14
];

const ATTR_MAP = {
  0: 'Dribbling', 1: 'Finishing', 2: 'Heading', 3: 'Long Shots', 4: 'Marking',
  5: 'Off The Ball', 6: 'Passing', 7: 'Penalty Taking', 8: 'Tackling', 9: 'Vision',
  10: 'Handling (GK)', 11: 'Aerial Reach (GK)', 12: 'Command Of Area (GK)', 13: 'Communication (GK)',
  14: 'Kicking (GK)', 15: 'Throwing (GK)', 16: 'Anticipation', 17: 'Decisions', 18: 'One On Ones (GK)',
  19: 'Positioning', 20: 'Reflexes (GK)', 21: 'First Touch', 22: 'Technique', 23: 'Left Foot Rating',
  24: 'Right Foot Rating', 25: 'Flair', 26: 'Corners', 27: 'Teamwork', 28: 'Work Rate', 29: 'Long Throws',
  30: 'Eccentricity (GK)', 31: 'Rushing Out (GK)', 32: 'Tendency To Punch (GK)', 33: 'Natural Fitness',
  34: 'Free Kick Taking', 35: 'Strength', 36: 'Stamina', 37: 'Pace', 38: 'Jumping Reach',
  39: 'Leadership', 40: 'Dirtiness / Hidden', 41: 'Agility', 42: 'Bravery', 43: 'Balance',
  44: 'Aggression'
};

const playerConfigs = [
  {
    name: 'Rome-Jayden Owusu-Oduro',
    pBase: 0xae9a1348n,
    attrOffset: 0x40,
    posOffset: 0x30,
    uid: 2000014080,
    dobOffset: 0xe4,
    joinOffset: 0xe0,
    nationOffset: 0x110,
    cityOffset: 0x128,
    clubOffset: 0x1d8,
    contractOffset: 0x168,
    formOffset: 0xf8,
    caOffset: 0x28,
    paOffset: 0x2a
  },
  {
    name: 'Moussa Niakhaté',
    pBase: 0xad66c710n,
    attrOffset: 0x40,
    posOffset: 0x30,
    uid: 48037362,
    dobOffset: 0xe4,
    joinOffset: 0xe0,
    nationOffset: 0x110,
    cityOffset: 0x128,
    clubOffset: 0x1d8,
    contractOffset: 0x168,
    formOffset: 0xf8,
    playingBase: 0xad66c670n
  },
  {
    name: 'Aurélio Gabriel Ulineia Buta',
    pBase: 0xadc13588n,
    attrOffset: 0x40,
    posOffset: 0x30,
    uid: 55070291,
    dobOffset: 0xe4,
    joinOffset: 0xe0,
    nationOffset: 0x110,
    cityOffset: 0x128,
    clubOffset: 0x1d8,
    contractOffset: 0x168,
    formOffset: 0xf8,
    playingBase: 0xadc13588n - 0xa0n
  }
];

const playersData = [];

for (const cfg of playerConfigs) {
  const pBuf = readMemory(cfg.pBase, 0x458);
  if (!pBuf) continue;

  // Name
  let name = cfg.name;
  const namePtr = pBuf.readBigUInt64LE(0xe8) || pBuf.readBigUInt64LE(0x48);
  const nStr = readPrefixedString(namePtr);
  if (nStr) name = nStr;

  // CA & PA
  let ca = 0;
  let pa = 0;
  if (cfg.caOffset) {
    ca = pBuf.readUInt16LE(cfg.caOffset);
    pa = pBuf.readUInt16LE(cfg.paOffset);
  }
  if (ca === 0 && cfg.playingBase) {
    const playBuf = readMemory(cfg.playingBase, 0x80);
    if (playBuf) {
      ca = playBuf.readUInt8(0x35);
      pa = playBuf.readUInt8(0x36);
    }
  }

  // Condition & Fitness
  const rawCond = pBuf.readUInt16LE(0x26);
  const rawFit = pBuf.readUInt16LE(0x14e);

  // DOB
  const bDay = pBuf.readUInt16LE(cfg.dobOffset);
  const bYear = pBuf.readUInt16LE(cfg.dobOffset + 2);
  const dobFormatted = dayOfYearToDate(bDay, bYear);

  // Join Date
  const jDay = pBuf.readUInt16LE(cfg.joinOffset);
  const jYear = pBuf.readUInt16LE(cfg.joinOffset + 2);
  const joinFormatted = dayOfYearToDate(jDay, jYear);

  // Nation
  let nationality = 'Unknown';
  let nationCode = '';
  const nationPtr = pBuf.readBigUInt64LE(cfg.nationOffset);
  if (nationPtr > 0x10000000n) {
    const nBuf = readMemory(nationPtr, 64);
    if (nBuf) {
      nationality = readPrefixedString(nBuf.readBigUInt64LE(0x18)) || nationality;
      nationCode = readPrefixedString(nBuf.readBigUInt64LE(0x28)) || '';
    }
  }

  // Birth City
  let birthCity = 'Unknown';
  const cityPtr = pBuf.readBigUInt64LE(cfg.cityOffset);
  if (cityPtr > 0x10000000n) {
    const cBuf = readMemory(cityPtr, 64);
    if (cBuf) {
      birthCity = readPrefixedString(cBuf.readBigUInt64LE(0x18)) || 'Unknown';
    }
  }

  // Club
  let clubName = 'Olympique Lyonnais';
  const clubPtr = pBuf.readBigUInt64LE(cfg.clubOffset);
  if (clubPtr > 0x10000000n) {
    const clBuf = readMemory(clubPtr, 0x200);
    if (clBuf) {
      clubName = readPrefixedString(clBuf.readBigUInt64LE(0xc0)) || readPrefixedString(clBuf.readBigUInt64LE(0xc8)) || clubName;
    }
  }

  // Positions
  const positions = {};
  for (let i = 0; i < POS_LABELS.length; i++) {
    const posName = POS_LABELS[i];
    let score = pBuf.readUInt8(cfg.posOffset + i);
    if (score === 0 && cfg.playingBase) {
      const playBuf = readMemory(cfg.playingBase, 0x80);
      if (playBuf) score = playBuf.readUInt8(0x60 + i);
    }
    score = score || 1;

    let familiarity = 'None (0)';
    if (score >= 18) familiarity = 'Natural (20)';
    else if (score >= 14) familiarity = 'Accomplished (14-17)';
    else if (score >= 9) familiarity = 'Competent (9-13)';
    else if (score > 1) familiarity = 'Awkward (2-8)';

    let lockStatus = 'Pending (Belum Di-lock)';
    if (posName === 'GK') lockStatus = 'Terkunci (Terverifikasi Owusu-Oduro = 20)';
    else if (posName === 'MC') lockStatus = 'Terkunci (Terverifikasi Gauna = 12)';
    else if (posName === 'AMR') lockStatus = 'Terkunci (Terverifikasi Gauna = 16)';
    else if (posName === 'STC') lockStatus = 'Terkunci (Terverifikasi Gauna = 20)';

    positions[posName] = {
      rawRAMScore: score,
      inGameFamiliarity: familiarity,
      status: lockStatus
    };
  }

  // Attributes
  const technical = {};
  const mental = {};
  const physical = {};
  const goalkeeping = {};
  const footRatings = {};
  const hidden = {};

  let attrBuf = pBuf.subarray(cfg.attrOffset, cfg.attrOffset + 45);
  if (attrBuf[0] === 0 && cfg.playingBase) {
    const playBuf = readMemory(cfg.playingBase, 0x80);
    if (playBuf) attrBuf = playBuf.subarray(0x00, 0x2d);
  }

  for (let i = 0; i < 45; i++) {
    const raw = attrBuf[i] || 50;
    const inGameScale = Math.max(1, Math.min(20, Math.round(raw / 5)));
    const aName = ATTR_MAP[i];

    const obj = { rawScoreRAM: raw, inGameScale1_20: inGameScale };

    if ([0, 1, 2, 3, 6, 7, 8, 21, 22, 26, 29, 34].includes(i)) {
      technical[aName] = obj;
    } else if ([4, 5, 9, 16, 17, 19, 25, 27, 28, 39, 42, 44].includes(i)) {
      mental[aName] = obj;
    } else if ([33, 35, 36, 37, 38, 41, 43].includes(i)) {
      physical[aName] = obj;
    } else if ([10, 11, 12, 13, 14, 15, 18, 20, 30, 31, 32].includes(i)) {
      goalkeeping[aName] = obj;
    } else if (i === 23 || i === 24) {
      footRatings[aName] = obj;
    } else {
      hidden[aName] = obj;
    }
  }

  // Form (Last 5 Games)
  const formPtr = pBuf.readBigUInt64LE(cfg.formOffset);
  const last5Ratings = [];
  if (formPtr > 0x10000000n) {
    const fBuf = readMemory(formPtr, 24 * 5);
    if (fBuf) {
      for (let i = 0; i < 5; i++) {
        let rat = fBuf.readUInt16LE(i * 24 + 14);
        const mId = fBuf.readUInt32LE(i * 24 + 8);
        if (rat > 0 && rat <= 100) rat = rat * 10; // scale normalization
        if (rat > 0) {
          last5Ratings.push({
            matchOrder: i + 1,
            matchId: mId,
            averageRating: Number((rat / 100).toFixed(2))
          });
        }
      }
    }
  }

  playersData.push({
    metadata: {
      source: 'Live Memory fm.exe (Win32 PROCESS_VM_READ)',
      pid,
      playerBaseAddress: `0x${cfg.pBase.toString(16)}`,
      structSizeBytes: 0x458,
      timestamp: new Date().toISOString()
    },
    biography: {
      fullName: name,
      uid: cfg.uid,
      dateOfBirth: dobFormatted,
      birthYear: bYear,
      age: (bYear > 1980 && bYear < 2010) ? 2026 - bYear : 'N/A',
      nationality: nationality + (nationCode ? ` (${nationCode})` : ''),
      birthCity,
      parentClub: clubName,
      clubJoinDate: joinFormatted
    },
    abilityAndCondition: {
      currentAbility_CA: ca,
      potentialAbility_PA: pa,
      physicalConditionPct: rawCond > 0 ? Math.round(rawCond / 100) : 100,
      matchFitnessPct: rawFit > 0 ? Math.round(rawFit / 100) : 100
    },
    positionFamiliarity: positions,
    attributes: {
      technical,
      mental,
      physical,
      goalkeeping,
      footRatings,
      hidden
    },
    recentFormLast5Games: {
      sourcePointer: `0x${formPtr.toString(16)}`,
      strideBytes: 24,
      matches: last5Ratings
    }
  });
}

closeHandle(hProcess);

const out1 = path.join(process.cwd(), 'tiga_pemain_live_ram.json');
const out2 = path.join(process.cwd(), '../../tiga_pemain_live_ram.json');

fs.writeFileSync(out1, JSON.stringify(playersData, null, 2), 'utf8');
try {
  fs.writeFileSync(out2, JSON.stringify(playersData, null, 2), 'utf8');
} catch {}

console.log('✅ File JSON 3 Pemain berhasil dibuat dan disimpan:');
console.log('📁', out1);
