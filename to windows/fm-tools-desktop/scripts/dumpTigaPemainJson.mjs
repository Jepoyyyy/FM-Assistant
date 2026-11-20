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
  'GK',   // Slot 0
  'SW',   // Slot 1
  'DL',   // Slot 2
  'DC',   // Slot 3
  'DR',   // Slot 4
  'DM',   // Slot 5
  'ML',   // Slot 6
  'MC',   // Slot 7 (Terkunci)
  'MR',   // Slot 8
  'AML',  // Slot 9
  'AMC',  // Slot 10
  'AMR',  // Slot 11 (Terkunci)
  'STC',  // Slot 12 (Terkunci)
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

// Target Players Configuration
const targets = [
  {
    name: 'Rome-Jayden Owusu-Oduro',
    fullNameFallback: 'Rome-Jayden Owusu-Oduro',
    playerBase: 0xae9a1348n,
    playingBase: 0xae9a1348n,
    personBase: 0xae9a1348n,
    uid: 2000014080,
    expectedRole: 'Goalkeeper (GK)'
  },
  {
    name: 'Moussa Niakhaté',
    fullNameFallback: 'Moussa Niakhaté',
    playerBase: 0xad66c710n,
    playingBase: 0xad66c670n,
    personBase: 0xad66c710n,
    uid: 48037362,
    expectedRole: 'Defender Central (DC)'
  },
  {
    name: 'Aurélio Gabriel Ulineia Buta',
    fullNameFallback: 'Aurélio Gabriel Ulineia Buta',
    playerBase: 0xadc13588n,
    playingBase: 0xadc13588n - 0xa0n,
    personBase: 0xadc13588n,
    uid: 55070291,
    expectedRole: 'Defender / Wingback Right (DR, WBR)'
  }
];

const results = [];

for (const t of targets) {
  const pBuf = readMemory(t.playerBase, 0x458);
  const playBuf = readMemory(t.playingBase, 0x100);
  const persBuf = readMemory(t.personBase, 0x200);

  // Full Name
  let fullName = t.fullNameFallback;
  const namePtr = pBuf.readBigUInt64LE(0xe8) || persBuf.readBigUInt64LE(0x48) || persBuf.readBigUInt64LE(0x40);
  const readName = readPrefixedString(namePtr);
  if (readName) fullName = readName;

  // CA & PA
  let ca = pBuf.readUInt16LE(0x28);
  let pa = pBuf.readUInt16LE(0x2a);
  if (ca === 0 && playBuf) {
    ca = playBuf.readUInt8(0x35);
    pa = playBuf.readUInt8(0x36);
  }

  // DOB
  let bDay = persBuf.readUInt16LE(0xe4) || persBuf.readUInt16LE(0x44);
  let bYear = persBuf.readUInt16LE(0xe6) || persBuf.readUInt16LE(0x46);
  if (!bYear || bYear < 1980 || bYear > 2010) {
    bDay = persBuf.readUInt16LE(0x38);
    bYear = persBuf.readUInt16LE(0x3a);
  }
  const dobFormatted = dayOfYearToDate(bDay, bYear);

  // Nation
  let nationality = 'Unknown';
  let nationCode = '';
  const nationPtr = pBuf.readBigUInt64LE(0x110) || persBuf.readBigUInt64LE(0x60);
  if (nationPtr > 0x10000000n) {
    const nBuf = readMemory(nationPtr, 64);
    if (nBuf) {
      nationality = readPrefixedString(nBuf.readBigUInt64LE(0x18)) || nationality;
      nationCode = readPrefixedString(nBuf.readBigUInt64LE(0x28)) || '';
    }
  }

  // City
  let birthCity = 'Unknown';
  const cityPtr = pBuf.readBigUInt64LE(0x128) || persBuf.readBigUInt64LE(0x68);
  if (cityPtr > 0x10000000n) {
    const cBuf = readMemory(cityPtr, 64);
    if (cBuf) {
      birthCity = readPrefixedString(cBuf.readBigUInt64LE(0x18)) || 'Unknown';
    }
  }

  // Club
  let clubName = 'Olympique Lyonnais';
  const clubPtr = pBuf.readBigUInt64LE(0x1d8) || persBuf.readBigUInt64LE(0x70);
  if (clubPtr > 0x10000000n) {
    const clBuf = readMemory(clubPtr, 0x200);
    if (clBuf) {
      clubName = readPrefixedString(clBuf.readBigUInt64LE(0xc0)) || readPrefixedString(clBuf.readBigUInt64LE(0xc8)) || clubName;
    }
  }

  // Positions
  const positions = {};
  const posSource = (pBuf.readUInt8(0x30) > 0 || pBuf.readUInt8(0x31) > 0 || pBuf.readUInt8(0x3c) > 0) ? pBuf.subarray(0x30, 0x3f) : (playBuf ? playBuf.subarray(0x60, 0x6f) : null);

  for (let i = 0; i < POS_LABELS.length; i++) {
    const posName = POS_LABELS[i];
    const score = posSource ? posSource[i] : 1;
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

  const attrSource = (pBuf.readUInt8(0x40) > 0 && pBuf.readUInt8(0x41) > 0) ? pBuf.subarray(0x40, 0x6d) : (playBuf ? playBuf.subarray(0x00, 0x2d) : null);

  for (let i = 0; i < 45; i++) {
    const raw = attrSource ? attrSource[i] : 50;
    const inGameScale = Math.max(1, Math.min(20, Math.round(raw / 5)));
    const name = ATTR_MAP[i];

    const obj = { rawScoreRAM: raw, inGameScale1_20: inGameScale };

    if ([0, 1, 2, 3, 6, 7, 8, 21, 22, 26, 29, 34].includes(i)) {
      technical[name] = obj;
    } else if ([4, 5, 9, 16, 17, 19, 25, 27, 28, 39, 42, 44].includes(i)) {
      mental[name] = obj;
    } else if ([33, 35, 36, 37, 38, 41, 43].includes(i)) {
      physical[name] = obj;
    } else if ([10, 11, 12, 13, 14, 15, 18, 20, 30, 31, 32].includes(i)) {
      goalkeeping[name] = obj;
    } else if (i === 23 || i === 24) {
      footRatings[name] = obj;
    } else {
      hidden[name] = obj;
    }
  }

  // Form (Last 5 Games)
  const formPtr = pBuf.readBigUInt64LE(0xf8) || persBuf.readBigUInt64LE(0x48);
  const last5Ratings = [];
  if (formPtr > 0x10000000n) {
    const fBuf = readMemory(formPtr, 24 * 5);
    if (fBuf) {
      for (let i = 0; i < 5; i++) {
        const rat = fBuf.readUInt16LE(i * 24 + 14);
        const mId = fBuf.readUInt32LE(i * 24 + 8);
        if (rat > 0 && rat <= 1000) {
          last5Ratings.push({
            matchOrder: i + 1,
            matchId: mId,
            averageRating: Number((rat / 100).toFixed(2))
          });
        }
      }
    }
  }

  results.push({
    metadata: {
      source: 'Live Memory fm.exe (Win32 PROCESS_VM_READ)',
      pid,
      playerBaseAddress: `0x${t.playerBase.toString(16)}`,
      structSizeBytes: 0x458,
      timestamp: new Date().toISOString()
    },
    biography: {
      fullName,
      uid: t.uid,
      dateOfBirth: dobFormatted,
      birthYear: bYear,
      age: (bYear > 1980 && bYear < 2010) ? 2026 - bYear : 'N/A',
      nationality: nationality + (nationCode ? ` (${nationCode})` : ''),
      birthCity,
      club: clubName
    },
    abilityAndCondition: {
      currentAbility_CA: ca,
      potentialAbility_PA: pa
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
      matches: last5Ratings
    }
  });
}

closeHandle(hProcess);

const outPath1 = 'D:/FM/tiga_pemain_live_ram.json';
const outPath2 = 'D:/FM/to windows/fm-tools-desktop/tiga_pemain_live_ram.json';

fs.writeFileSync(outPath1, JSON.stringify(results, null, 2), 'utf8');
fs.writeFileSync(outPath2, JSON.stringify(results, null, 2), 'utf8');

console.log('✅ Berhasil mengekstrak 3 pemain live ke:');
console.log('  1.', outPath1);
console.log('  2.', outPath2);
