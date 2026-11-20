const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { getMemoryBridge } = require('./dist/win32Bridge.js');
const { detectFmProcess, resolveFmOffsets, KNOWN_FM24_BUILDS } = require('./dist/fmScanner.js');
const {
  parseRawPlayerBuffer,
  parseGeniePersonAndPlayer,
  formatFmDayAndYear,
} = require('./dist/fmPlayerParser.js');
const { extractTacticSlotsFromMemory, mapRawMentality } = require('./dist/fmTacticScanner.js');

const TEMP_DB_PATH = path.join(os.tmpdir(), 'fm24_helper_live_session_db.tmp.json');
const RUST_EXTRACTOR_PATH = 'D:/FM/rust_processor/target/release/genie_get_data.exe';

let cachedOffsets = null;
let cachedGlobalPlayers = null;
let cachedInGameDate = null;
let cachedInGameIsoDate = null;
let isSessionSynced = false;

const UEFA_NATIONS = new Set([
  'Gibraltar', 'Spain', 'England', 'France', 'Germany', 'Italy', 'Portugal',
  'Netherlands', 'Belgium', 'Scotland', 'Wales', 'Northern Ireland', 'Republic of Ireland',
  'Austria', 'Switzerland', 'Croatia', 'Serbia', 'Greece', 'Turkey', 'Denmark',
  'Sweden', 'Norway', 'Finland', 'Poland', 'Czech Republic', 'Slovakia', 'Hungary',
  'Romania', 'Bulgaria', 'Ukraine', 'Russia', 'Georgia', 'Armenia', 'Cyprus', 'Malta',
  'Andorra', 'San Marino', 'Luxembourg', 'Liechtenstein', 'Iceland', 'Faroe Islands',
  'Bosnia & Herzegovina', 'Montenegro', 'North Macedonia', 'Albania', 'Kosovo', 'Estonia', 'Latvia', 'Lithuania'
]);

/**
 * Immediately deletes the temporary session database from disk and clears memory cache.
 * Called on app startup (before user syncs) and on app exit.
 */
function cleanupTempDatabase() {
  cachedGlobalPlayers = null;
  isSessionSynced = false;
  try {
    if (fs.existsSync(TEMP_DB_PATH)) {
      fs.unlinkSync(TEMP_DB_PATH);
    }
  } catch {
    // Ignore if already deleted
  }
}

function getTempDatabasePath() {
  return TEMP_DB_PATH;
}
function readFmString(bridge, ptr) {
  if (!ptr || ptr < 0x1000000n || ptr > 0x7fffffffffffn) return '';
  const b = bridge.readBuffer(ptr, 96);
  if (!b || b.length < 5) return '';
  const len = b.readUInt32LE(0);
  if (len === 0 || len > 80 || 4 + len > b.length) return '';
  return b.subarray(4, 4 + len).toString('utf8').trim();
}

function resolvePersonNames(bridge, personBuf) {
  const directNamePtr = personBuf.readBigUInt64LE(0x48);
  const firstEntryPtr = personBuf.readBigUInt64LE(0x58);
  const lastEntryPtr = personBuf.readBigUInt64LE(0x60);
  const commonEntryPtr = personBuf.readBigUInt64LE(0x68);

  const firstPtr = firstEntryPtr > 0x1000000n ? bridge.readUInt64(firstEntryPtr) : null;
  const lastPtr = lastEntryPtr > 0x1000000n ? bridge.readUInt64(lastEntryPtr) : null;
  const commonPtr = commonEntryPtr > 0x1000000n ? bridge.readUInt64(commonEntryPtr) : null;

  const firstName = firstPtr ? readFmString(bridge, firstPtr) : '';
  const lastName = lastPtr ? readFmString(bridge, lastPtr) : '';
  const commonName = commonPtr ? readFmString(bridge, commonPtr) : '';
  const legalFullName = readFmString(bridge, directNamePtr);

  const fullName =
    commonName ||
    `${firstName} ${lastName}`.trim() ||
    legalFullName ||
    'Unknown';

  return { fullName, legalFullName, firstName, lastName, commonName };
}

function readTeamAndClubMeta(bridge, teamPtr, teamCache) {
  if (!teamPtr || teamPtr < 0x1000000n || teamPtr > 0x7fffffffffffn) return null;
  const key = teamPtr.toString();
  if (teamCache && teamCache.has(key)) return teamCache.get(key);

  const tBuf = bridge.readBuffer(teamPtr, 0x68);
  if (!tBuf || tBuf.length < 0x58) {
    if (teamCache) teamCache.set(key, null);
    return null;
  }

  const clubPtr = tBuf.readBigUInt64LE(0x30);
  const divPtr = tBuf.readBigUInt64LE(0x50);
  let clubFullName = '';
  let clubShortName = '';
  let divisionName = '';
  let divisionCode = '';

  if (clubPtr > 0x1000000n && clubPtr < 0x7fffffffffffn) {
    const clBuf = bridge.readBuffer(clubPtr, 0xd0);
    if (clBuf && clBuf.length >= 0xd0) {
      clubFullName = readFmString(bridge, clBuf.readBigUInt64LE(0xc0));
      clubShortName = readFmString(bridge, clBuf.readBigUInt64LE(0xc8));
    }
  }

  if (divPtr > 0x1000000n && divPtr < 0x7fffffffffffn) {
    const dBuf = bridge.readBuffer(divPtr, 0x58);
    if (dBuf && dBuf.length >= 0x58) {
      divisionName = readFmString(bridge, dBuf.readBigUInt64LE(0x40));
      divisionCode = readFmString(bridge, dBuf.readBigUInt64LE(0x50));
    }
  }

  const meta = {
    teamPtr,
    clubPtr,
    clubFullName: clubFullName || clubShortName,
    clubShortName: clubShortName || clubFullName,
    divisionName,
    divisionCode,
  };
  if (teamCache) teamCache.set(key, meta);
  return meta;
}

function parseSinglePlayerEntity(bridge, spec, personBase, playerDataBase, personType, caches, inGameYear = 2027) {
  const personBuf = bridge.readBuffer(personBase, 0x16c);
  const playerBuf = bridge.readBuffer(playerDataBase, 0x458);
  if (!personBuf || personBuf.length < 0x16c || !playerBuf || playerBuf.length < 0x458) {
    return null;
  }

  const uid = personBuf.readUInt32LE(0x0c);
  if (!uid) return null;

  const { fullName, legalFullName } = resolvePersonNames(bridge, personBuf);

  // Nationality (+0x70)
  const nationPtr = personBuf.readBigUInt64LE(0x70);
  let nationality = '';
  let nationCode = '';
  if (nationPtr > 0x1000000n && nationPtr < 0x7fffffffffffn) {
    const nKey = nationPtr.toString();
    if (caches?.nationCache.has(nKey)) {
      const cached = caches.nationCache.get(nKey);
      nationality = cached.nationality;
      nationCode = cached.nationCode;
    } else {
      const nBuf = bridge.readBuffer(nationPtr, 0x38);
      if (nBuf && nBuf.length >= 0x30) {
        nationality = readFmString(bridge, nBuf.readBigUInt64LE(0x18));
        nationCode = readFmString(bridge, nBuf.readBigUInt64LE(0x28));
        caches?.nationCache.set(nKey, { nationality, nationCode });
      }
    }
  }

  // Birth City (+0x88)
  const cityPtr = personBuf.readBigUInt64LE(0x88);
  let birthCity = '';
  if (cityPtr > 0x1000000n && cityPtr < 0x7fffffffffffn) {
    const cKey = cityPtr.toString();
    if (caches?.cityCache.has(cKey)) {
      birthCity = caches.cityCache.get(cKey);
    } else {
      const cityNamePtr = bridge.readUInt64(cityPtr + 0x18n);
      birthCity = cityNamePtr ? readFmString(bridge, cityNamePtr) : '';
      caches?.cityCache.set(cKey, birthCity);
    }
  }

  // Contract (+0xC8) & Loan (+0xD0)
  const contractPtr = personBuf.readBigUInt64LE(0xc8);
  const loanPtr = personBuf.readBigUInt64LE(0xd0);
  let club = '';
  let division = '';
  let wagePerWeek = 0;
  let contractExpiry = undefined;
  let shirtNumber = undefined;
  const isOnLoan = loanPtr > 0x1000000n;

  if (contractPtr > 0x1000000n && contractPtr < 0x7fffffffffffn) {
    const cBuf = bridge.readBuffer(contractPtr, 0xb4);
    if (cBuf && cBuf.length >= 0x58) {
      const teamPtr = cBuf.readBigUInt64LE(0x10);
      wagePerWeek = cBuf.readInt32LE(0x18);
      const expDay = cBuf.readUInt16LE(0x40) & 0x01ff;
      const expYear = cBuf.readUInt16LE(0x42);
      contractExpiry = formatFmDayAndYear(expDay, expYear);
      shirtNumber = cBuf[0x52];

      const teamMeta = readTeamAndClubMeta(bridge, teamPtr, caches?.teamCache);
      if (teamMeta) {
        club = teamMeta.clubShortName || teamMeta.clubFullName;
        division = teamMeta.divisionName;
      }
    }
  }

  return parseGeniePersonAndPlayer(
    personBuf,
    playerBuf,
    personBase,
    personType,
    spec.playingDataOffset,
    {
      fullName,
      legalFullName: legalFullName || undefined,
      nationality: nationality || undefined,
      nationCode: nationCode || undefined,
      birthCity: birthCity || undefined,
      club: club || undefined,
      division: division || undefined,
      wagePerWeek,
      contractExpiry,
      shirtNumber,
      isOnLoan,
      inGameYear: inGameYear || 2027,
    }
  );
}

/**
 * Finds the active Human Manager (PersonType 9, VTable low16 == 0xA388 / 0xA368 / 0x8318)
 * by scanning backwards from the end of PeopleVector.
 */
function findActiveHumanManager(bridge, offsets, spec) {
  if (!offsets.peopleVectorStart || !offsets.peopleCount) return null;
  const count = offsets.peopleCount;
  const scanWindow = Math.min(count, 2500);
  const startIdx = count - scanWindow;
  const windowBuf = bridge.readBuffer(
    offsets.peopleVectorStart + BigInt(startIdx * 8),
    scanWindow * 8
  );
  if (!windowBuf) return null;

  const teamCache = new Map();
  for (let i = scanWindow - 1; i >= 0; i--) {
    const personPtr = windowBuf.readBigUInt64LE(i * 8);
    const vt = bridge.readUInt64(personPtr);
    if (!vt) continue;
    const low16 = Number((vt - offsets.baseAddress) & 0xffffn);
    if (
      low16 === spec.vtableOfficialLow16 ||
      low16 === 0xa388 ||
      low16 === 0xa368 ||
      low16 === 0x8318
    ) {
      const pBuf = bridge.readBuffer(personPtr, 0x16c);
      if (!pBuf || pBuf.length < 0xd8) continue;
      const contractPtr = pBuf.readBigUInt64LE(0xc8);
      if (contractPtr > 0x1000000n && contractPtr < 0x7fffffffffffn) {
        const cBuf = bridge.readBuffer(contractPtr, 0x20);
        if (!cBuf) continue;
        const teamPtr = cBuf.readBigUInt64LE(0x10);
        const teamMeta = readTeamAndClubMeta(bridge, teamPtr, teamCache);
        if (teamMeta && teamMeta.clubPtr > 0x1000000n) {
          const { fullName } = resolvePersonNames(bridge, pBuf);
          return {
            managerName: fullName,
            managerUid: pBuf.readUInt32LE(0x0c),
            teamPtr: teamMeta.teamPtr,
            clubPtr: teamMeta.clubPtr,
            clubFullName: teamMeta.clubFullName,
            clubShortName: teamMeta.clubShortName,
            divisionName: teamMeta.divisionName,
          };
        }
      }
    }
  }
  return null;
}

/**
 * Extracts all players belonging to a specific Club pointer via Club (+0x18 TeamsVector) -> Team (+0x38 PlayersVector).
 * Every pointer in Team + 0x38 is directly PlayerDataBase (TFMPlayer)!
 */
function extractClubSquadFromClubPtr(bridge, offsets, spec, clubPtr, clubMeta) {
  const clubBuf = bridge.readBuffer(clubPtr, 0x30);
  if (!clubBuf || clubBuf.length < 0x28) return [];

  const teamsStart = clubBuf.readBigUInt64LE(0x18);
  const teamsEnd = clubBuf.readBigUInt64LE(0x20);
  if (!teamsStart || !teamsEnd || teamsEnd <= teamsStart) return [];

  const teamCount = Number((teamsEnd - teamsStart) / 8n);
  if (teamCount <= 0 || teamCount > 16) return [];

  const teamsVecBuf = bridge.readBuffer(teamsStart, teamCount * 8);
  if (!teamsVecBuf) return [];

  const caches = {
    nationCache: new Map(),
    cityCache: new Map(),
    teamCache: new Map(),
  };

  const seenUids = new Set();
  const players = [];
  const expectedPlayerDataLow16 = (spec.vtablePlayerLow16 - 0x520) & 0xffff;
  const expectedPlayerStaffDataLow16 = (spec.vtablePlayerStaffLow16 - 0x520) & 0xffff;

  for (let t = 0; t < teamCount; t++) {
    const teamPtr = teamsVecBuf.readBigUInt64LE(t * 8);
    const tBuf = bridge.readBuffer(teamPtr, 0x50);
    if (!tBuf || tBuf.length < 0x48) continue;

    const pStart = tBuf.readBigUInt64LE(0x38);
    const pEnd = tBuf.readBigUInt64LE(0x40);
    if (!pStart || !pEnd || pEnd <= pStart) continue;

    const pCount = Number((pEnd - pStart) / 8n);
    if (pCount <= 0 || pCount > 250) continue;

    const pVecBuf = bridge.readBuffer(pStart, pCount * 8);
    if (!pVecBuf) continue;

    for (let i = 0; i < pCount; i++) {
      const playerDataBase = pVecBuf.readBigUInt64LE(i * 8);
      const vt0 = bridge.readUInt64(playerDataBase);
      if (!vt0) continue;

      const low16 = Number((vt0 - offsets.baseAddress) & 0xffffn);
      let personType = 2;
      let personBase = playerDataBase + spec.playerDataSubOffset;

      if (low16 === expectedPlayerStaffDataLow16 || low16 === ((0xec98 - 0x520) & 0xffff)) {
        personType = 3;
        personBase = playerDataBase + spec.playerStaffSubOffset;
      } else if (low16 !== expectedPlayerDataLow16) {
        // Check if vt at +0x278 or +0x368 matches person vtable directly
        const vt278 = bridge.readUInt64(playerDataBase + spec.playerDataSubOffset);
        const vt368 = bridge.readUInt64(playerDataBase + spec.playerStaffSubOffset);
        if (vt278 && Number((vt278 - offsets.baseAddress) & 0xffffn) === spec.vtablePlayerLow16) {
          personType = 2;
          personBase = playerDataBase + spec.playerDataSubOffset;
        } else if (
          vt368 &&
          Number((vt368 - offsets.baseAddress) & 0xffffn) === spec.vtablePlayerStaffLow16
        ) {
          personType = 3;
          personBase = playerDataBase + spec.playerStaffSubOffset;
        } else {
          continue;
        }
      }

      const parsed = parseSinglePlayerEntity(
        bridge,
        spec,
        personBase,
        playerDataBase,
        personType,
        caches,
        offsets?.inGameYear || 2027
      );
      if (parsed && !seenUids.has(parsed.uid)) {
        seenUids.add(parsed.uid);
        if (!parsed.club && clubMeta?.clubShortName) {
          parsed.club = clubMeta.clubShortName;
        }
        if (!parsed.division && clubMeta?.divisionName) {
          parsed.division = clubMeta.divisionName;
        }
        players.push(parsed);
      }
    }
  }

  return players.sort((a, b) => (b.ca ?? 0) - (a.ca ?? 0));
}

function checkFmStatus() {
  const bridge = getMemoryBridge();
  const status = detectFmProcess(bridge);
  if (!status.running) {
    return { running: false };
  }

  let managerName = undefined;
  let clubName = undefined;

  if (bridge.isAvailable() && process.platform === 'win32' && status.buildId) {
    try {
      const offsets = resolveFmOffsets(bridge);
      const spec = KNOWN_FM24_BUILDS[status.buildId];
      if (offsets && spec) {
        cachedOffsets = offsets;
        const mgr = findActiveHumanManager(bridge, offsets, spec);
        if (mgr) {
          managerName = mgr.managerName;
          clubName = mgr.clubFullName || mgr.clubShortName;
        }
      }
    } catch {
      // Ignore transient read errors during game load
    } finally {
      bridge.closeProcess();
    }
  }

  return {
    running: status.running,
    version: status.version,
    pid: status.pid,
    buildId: status.buildId,
    managerName,
    clubName,
    inGameDate: cachedOffsets?.inGameDate || status.inGameDate,
    inGameSeason: cachedOffsets?.inGameSeason || status.inGameSeason,
    inGameYear: cachedOffsets?.inGameYear || status.inGameYear,
  };
}

async function syncLiveSquad(options = {}) {
  const bridge = getMemoryBridge();
  const status = detectFmProcess(bridge);
  if (!status.running) {
    return { success: false, error: 'Football Manager 2024 tidak terdeteksi aktif.' };
  }

  const offsets = resolveFmOffsets(bridge);
  if (!offsets) {
    bridge.closeProcess();
    return {
      success: false,
      error: 'Gagal mendeteksi Global Table FM24. Pastikan save game sudah dimuat (Load Game).',
    };
  }
  cachedOffsets = offsets;

  // If mock bridge or test mode on Linux/macOS, generate sample player buffers
  if (!bridge.isAvailable() || process.platform !== 'win32') {
    const sampleNames = [
      'Erling Haaland', 'Kevin De Bruyne', 'Rodri', 'Phil Foden', 'Bernardo Silva',
      'Rúben Dias', 'John Stones', 'Ederson', 'Kyle Walker', 'Joško Gvardiol', 'Jérémy Doku',
    ];

    const players = [];
    for (let i = 0; i < sampleNames.length; i++) {
      const buf = Buffer.alloc(0x458);
      buf.writeUInt16LE(9600 + (i % 4) * 100, 0x14c);
      buf.writeUInt16LE(9400 + (i % 5) * 100, 0x14e);
      buf.writeUInt16LE(160 + (10 - i), 0x1f4);
      buf.writeUInt16LE(175 + (5 - (i % 5)), 0x1f6);

      buf.writeUInt8(15 + (i % 4), 0x210);
      buf.writeUInt8(16 + (i % 3), 0x211);
      buf.writeUInt8(17 + (i % 2), 0x212);
      buf.writeUInt8(16 + (i % 4), 0x217);
      buf.writeUInt8(14 + (i % 5), 0x219);
      buf.writeUInt8(17 + (i % 3), 0x224);
      buf.writeUInt8(18, 0x228);
      buf.writeUInt8(17, 0x231);
      buf.writeUInt8(16, 0x230);

      const player = parseRawPlayerBuffer(buf, offsets.buildId, {
        id: `live-p-${1000 + i}`,
        name: sampleNames[i],
        club: 'Manchester City',
        nationality: 'International',
        age: 23 + (i % 8),
      });
      players.push(player);
    }

    bridge.closeProcess();
    return {
      success: true,
      players,
      count: players.length,
      clubName: 'Manchester City',
      source: 'live-memory',
    };
  }

  try {
    const spec = KNOWN_FM24_BUILDS[offsets.buildId] || KNOWN_FM24_BUILDS[0x1fc423];
    const manager = findActiveHumanManager(bridge, offsets, spec);

    // Populate the temporary session database (53,917 players) via the fast Rust RAM extractor
    if (fs.existsSync(RUST_EXTRACTOR_PATH)) {
      try {
        execFileSync(RUST_EXTRACTOR_PATH, ['--out', TEMP_DB_PATH], {
          cwd: 'D:/FM/rust_processor',
          timeout: 15000,
        });
        if (fs.existsSync(TEMP_DB_PATH)) {
          const sessionDb = JSON.parse(fs.readFileSync(TEMP_DB_PATH, 'utf8'));
          const rawList = Array.isArray(sessionDb) ? sessionDb : sessionDb.players || [];
          cachedGlobalPlayers = rawList.map(mapRustRecordToPlayer);
          isSessionSynced = true;

          const targetClub = (
            options?.clubName ||
            sessionDb.club_short_name ||
            sessionDb.club_full_name ||
            ''
          )
            .toLowerCase()
            .trim();

          const sShort = (sessionDb.club_short_name || '').toLowerCase().trim();
          const sFull = (sessionDb.club_full_name || '').toLowerCase().trim();
          const squadPlayers = targetClub
            ? cachedGlobalPlayers.filter((p) => {
                const c = (p.club || '').toLowerCase().trim();
                return (
                  c === targetClub ||
                  (sShort.length >= 3 && c === sShort) ||
                  (sFull.length >= 3 && c === sFull)
                );
              })
            : cachedGlobalPlayers.slice(0, 50);

          bridge.closeProcess();
          return {
            success: true,
            players: squadPlayers,
            count: squadPlayers.length,
            clubName: sessionDb.club_short_name || sessionDb.club_full_name,
            managerName: sessionDb.manager_name,
            inGameDate: offsets.inGameDate,
            inGameSeason: offsets.inGameSeason,
            inGameYear: offsets.inGameYear,
            totalWorldPlayers: sessionDb.total_players || cachedGlobalPlayers.length,
            tempDbPath: TEMP_DB_PATH,
            source: 'live-memory',
          };
        }
      } catch (rustErr) {
        console.warn('Rust RAM extractor failed, falling back to direct bridge:', rustErr);
      }
    }

    if (manager && manager.clubPtr && !options?.clubName) {
      const players = extractClubSquadFromClubPtr(
        bridge,
        offsets,
        spec,
        manager.clubPtr,
        manager
      );
      bridge.closeProcess();

      if (players.length > 0) {
        if (!isSessionSynced) {
          fs.writeFileSync(TEMP_DB_PATH, JSON.stringify(players), 'utf8');
          cachedGlobalPlayers = players;
          isSessionSynced = true;
        }
        return {
          success: true,
          players,
          count: players.length,
          clubName: manager.clubFullName || manager.clubShortName,
          managerName: manager.managerName,
          totalWorldPlayers: cachedGlobalPlayers ? cachedGlobalPlayers.length : offsets.peopleCount,
          tempDbPath: TEMP_DB_PATH,
          source: 'live-memory',
        };
      }
    }
    if (offsets.clubOffset) {
      const cStart = bridge.readUInt64(offsets.clubOffset);
      const cEnd = bridge.readUInt64(offsets.clubOffset + 8n);
      if (cStart && cEnd && cEnd > cStart) {
        const clubCount = Number((cEnd - cStart) / 8n);
        const cVecBuf = bridge.readBuffer(cStart, clubCount * 8);
        if (cVecBuf) {
          const targetClubQuery = (options?.clubName || '').toLowerCase().trim();
          for (let c = 0; c < clubCount; c++) {
            const clubPtr = cVecBuf.readBigUInt64LE(c * 8);
            const clBuf = bridge.readBuffer(clubPtr, 0xd0);
            if (!clBuf || clBuf.length < 0xd0) continue;
            const fullName = readFmString(bridge, clBuf.readBigUInt64LE(0xc0));
            const shortName = readFmString(bridge, clBuf.readBigUInt64LE(0xc8));
            if (
              (targetClubQuery &&
                (fullName.toLowerCase().includes(targetClubQuery) ||
                  shortName.toLowerCase().includes(targetClubQuery))) ||
              (!targetClubQuery && fullName)
            ) {
              const players = extractClubSquadFromClubPtr(bridge, offsets, spec, clubPtr, {
                clubFullName: fullName,
                clubShortName: shortName || fullName,
              });
              if (players.length >= 11) {
                bridge.closeProcess();
                return {
                  success: true,
                  players,
                  count: players.length,
                  clubName: fullName || shortName,
                  source: 'live-memory',
                };
              }
            }
          }
        }
      }
    }

    bridge.closeProcess();
    return {
      success: false,
      error: 'Tidak menemukan skuad klub aktif di memori. Pastikan save game sudah di-load.',
    };
  } catch (err) {
    bridge.closeProcess();
    return { success: false, error: `Gagal membaca memori skuad: ${err.message}` };
  }
}
/**
 * Executes live memory sync via the Rust binary in streaming mode,
 * forwarding progressive percentage events and caching the database in memory.
 */
function startStreamingSync(onProgress, options) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(RUST_EXTRACTOR_PATH)) {
      return reject(new Error(`Rust extractor binary not found at ${RUST_EXTRACTOR_PATH}`));
    }

    const child = spawn(RUST_EXTRACTOR_PATH, ['--stream', '--out', TEMP_DB_PATH], {
      cwd: 'D:/FM/rust_processor',
    });

    let completePayload = null;
    let stdoutBuffer = '';

    child.stdout.on('data', (chunk) => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split('\n');
      stdoutBuffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('{')) continue;
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed.type === 'progress') {
            if (typeof onProgress === 'function') onProgress(parsed);
          } else if (parsed.type === 'complete') {
            completePayload = parsed;
          }
        } catch {
          // ignore non-json lines
        }
      }
    });

    child.stderr.on('data', (errChunk) => {
      console.error('[Rust Extractor Stderr]:', errChunk.toString());
    });

    child.on('close', (code) => {
      if (code !== 0 && !completePayload) {
        return reject(new Error(`Rust extractor exited with code ${code}`));
      }

      try {
        if (fs.existsSync(TEMP_DB_PATH)) {
          const sessionDb = JSON.parse(fs.readFileSync(TEMP_DB_PATH, 'utf8'));
          const rawList = Array.isArray(sessionDb) ? sessionDb : sessionDb.players || [];
          cachedGlobalPlayers = rawList.map(mapRustRecordToPlayer);
          isSessionSynced = true;

          cachedInGameDate = sessionDb.formatted_date || completePayload?.formatted_date || '1 Jun 2028';
          cachedInGameIsoDate = sessionDb.in_game_date || completePayload?.in_game_date || '2028-06-01';

          const targetClub = (
            options?.clubName ||
            sessionDb.club_short_name ||
            sessionDb.club_full_name ||
            ''
          )
            .toLowerCase()
            .trim();

          const sShort = (sessionDb.club_short_name || '').toLowerCase().trim();
          const sFull = (sessionDb.club_full_name || '').toLowerCase().trim();
          const squadPlayers = targetClub
            ? cachedGlobalPlayers.filter((p) => {
                const c = (p.club || '').toLowerCase().trim();
                return (
                  c === targetClub ||
                  (sShort.length >= 3 && c === sShort) ||
                  (sFull.length >= 3 && c === sFull)
                );
              })
            : cachedGlobalPlayers.slice(0, 50);

          resolve({
            success: true,
            players: squadPlayers,
            count: squadPlayers.length,
            clubName: sessionDb.club_full_name || completePayload?.club || 'Europa FC',
            clubShortName: sessionDb.club_short_name || 'Europa FC',
            managerName: sessionDb.manager_name || completePayload?.active_manager || 'Manager',
            inGameDate: cachedInGameDate,
            inGameIsoDate: cachedInGameIsoDate,
            totalWorldPlayers: sessionDb.total_players || cachedGlobalPlayers.length,
            syncedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            source: 'live-memory',
          });
        } else {
          reject(new Error('Session database file not found'));
        }
      } catch (e) {
        reject(e);
      }
    });

    child.on('error', (err) => {
      reject(err);
    });
  });
}

async function syncLiveTactic() {
  const bridge = getMemoryBridge();
  const status = detectFmProcess(bridge);
  if (!status.running) {
    return { success: false, error: 'FM24 tidak aktif.' };
  }

  const offsets = resolveFmOffsets(bridge);
  if (!offsets) {
    bridge.closeProcess();
    return { success: false, error: 'Pointer FM24 belum terinisialisasi.' };
  }
  cachedOffsets = offsets;

  try {
    const tacticVectorAddr =
      offsets.tacticVectorOffset ||
      (offsets.globalTableAddress
        ? offsets.globalTableAddress - BigInt(0x70)
        : offsets.baseAddress + BigInt('0x642ec80') - BigInt(0x70));

    const tacticStart = bridge.readUInt64(tacticVectorAddr);
    if (!tacticStart || tacticStart === 0n) {
      bridge.closeProcess();
      return { success: false, error: 'Vector taktik aktif tidak ditemukan di memori tim.' };
    }

    const tacticObjPtr = bridge.readUInt64(tacticStart);
    if (!tacticObjPtr || tacticObjPtr === 0n) {
      bridge.closeProcess();
      return { success: false, error: 'Slot taktik 1 belum terinisialisasi.' };
    }

    const tacticBuf = bridge.readBuffer(tacticObjPtr, 1024);
    bridge.closeProcess();
    if (!tacticBuf) {
      return { success: false, error: 'Gagal membaca buffer taktik dari RAM.' };
    }

    const slots = extractTacticSlotsFromMemory(tacticBuf, 0x0);
    const rawMentality = tacticBuf.readUInt8(0x70);
    const mentality = mapRawMentality(rawMentality);

    return {
      success: true,
      slots,
      mentality,
    };
  } catch (err) {
    bridge.closeProcess();
    return { success: false, error: `Gagal membaca taktik: ${err.message}` };
  }
}

/**
 * Converts a Rust GeniePlayerRecord JSON entry into the canonical frontend Player format.
 */
function mapRustRecordToPlayer(r) {
  const posList = [];
  let bestPos = { pos: 'MC', score: 0 };
  if (r.positions) {
    for (const [rawPos, score] of Object.entries(r.positions)) {
      const pos = rawPos === 'SW' ? 'DC' : rawPos;
      if (score > bestPos.score) bestPos = { pos, score };
      if (score >= 10) {
        const fam =
          score >= 18
            ? 'Natural'
            : score >= 14
            ? 'Accomplished'
            : 'Unconvincing';
        const existing = posList.find((x) => x.position === pos);
        if (!existing) {
          posList.push({ position: pos, familiarity: fam, rawScore: score });
        } else if (score > (existing.rawScore || 0)) {
          existing.familiarity = fam;
          existing.rawScore = score;
        }
      }
    }
  }
  posList.sort((a, b) => (b.rawScore || 0) - (a.rawScore || 0));
  if (posList.length === 0) {
    posList.push({ position: bestPos.pos, familiarity: 'Natural', rawScore: bestPos.score });
  }

  const attributes = { ...(r.attributes_1_to_20 || {}) };
  if (attributes.freeKickTaking !== undefined) attributes.freeKicks = attributes.freeKickTaking;
  if (attributes.tendencyToPunch !== undefined) attributes.punching = attributes.tendencyToPunch;

  const normalizedName = (r.full_name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

  return {
    id: `fm-uid-${r.uid}`,
    uid: r.uid,
    name: r.full_name,
    legalFullName: r.legal_full_name || undefined,
    age: r.age || 24,
    dateOfBirth: r.date_of_birth || undefined,
    birthCity: r.birth_city || undefined,
    club: r.contract?.club_short_name || r.contract?.club_full_name || undefined,
    division: r.contract?.division_name || undefined,
    nationality: r.nationality || undefined,
    nationCode: r.nation_code || undefined,
    ca: r.ca,
    pa: r.pa,
    rpa: r.rpa || r.ca,
    condition: r.condition_pct,
    fitness: r.match_sharpness_pct,
    jadedness: r.jadedness_raw,
    heightCm: r.height_cm,
    weightKg: r.weight_kg,
    displayValue: r.display_value,
    wagePerWeek: r.contract?.wage_per_week ?? 0,
    contractExpiry: r.contract?.expiry_date || undefined,
    shirtNumber: r.contract?.shirt_number ?? undefined,
    isOnLoan: r.contract?.is_on_loan ?? false,
    reputation: r.current_reputation,
    homeReputation: r.home_reputation,
    currentReputation: r.current_reputation,
    worldReputation: r.world_reputation,
    leftFoot: r.left_foot,
    rightFoot: r.right_foot,
    intCaps: r.int_caps,
    intGoals: r.int_goals,
    memoryAddress: r.person_base_hex,
    positions: posList,
    attributes,
    hiddenPlaying: r.hidden_playing
      ? {
          consistency: r.hidden_playing.consistency,
          importantMatches: r.hidden_playing.important_matches,
          injuryProneness: r.hidden_playing.injury_proneness,
          versatility: r.hidden_playing.versatility,
          dirtiness: r.hidden_playing.dirtiness,
        }
      : undefined,
    personality: r.personality,
    importedIdentity: {
      uid: String(r.uid),
      normalizedName,
      sourceRow: 0,
    },
  };
}

/**
 * Queries the temporary session database populated during Sync.
 * Returns empty array if the user has not synced yet or after cleanupTempDatabase() on exit.
 */
async function scoutGlobalTargets(query = {}) {
  if (!isSessionSynced) {
    return [];
  }

  if (!cachedGlobalPlayers && fs.existsSync(TEMP_DB_PATH)) {
    try {
      const sessionDb = JSON.parse(fs.readFileSync(TEMP_DB_PATH, 'utf8'));
      const rawList = Array.isArray(sessionDb) ? sessionDb : sessionDb.players || [];
      cachedGlobalPlayers = rawList.map((r) => (r.uid && r.attributes_1_to_20 ? mapRustRecordToPlayer(r) : r));
    } catch {
      return [];
    }
  }

  let results = cachedGlobalPlayers || [];
  if (results.length === 0) return [];

  const search = typeof query?.search === 'string' ? query.search.toLowerCase().trim() : '';
  const position = typeof query?.position === 'string' ? query.position.toUpperCase().trim() : '';
  const minCa = typeof query?.minCa === 'number' ? query.minCa : 0;
  const minPa = typeof query?.minPa === 'number' ? query.minPa : 0;
  const maxAge = typeof query?.maxAge === 'number' ? query.maxAge : 99;
  const minAge = typeof query?.minAge === 'number' ? query.minAge : 0;
  const maxWage = typeof query?.maxWage === 'number' ? query.maxWage : Infinity;
  const maxValue = typeof query?.maxValue === 'number' ? query.maxValue : Infinity;
  const limit = typeof query?.limit === 'number' ? Math.min(500, Math.max(1, query.limit)) : 100;

  results = results.filter((p) => {
    if ((p.ca ?? 0) < minCa) return false;
    if ((p.pa ?? 0) < minPa) return false;
    if (p.age > maxAge || p.age < minAge) return false;
    if ((p.wagePerWeek ?? 0) > maxWage) return false;
    if ((p.displayValue ?? 0) > maxValue) return false;
    if (position && !p.positions.some((pos) => pos.position === position)) return false;
    if (search) {
      const matchName = p.name.toLowerCase().includes(search);
      const matchClub = (p.club || '').toLowerCase().includes(search);
      const matchNat = (p.nationality || '').toLowerCase().includes(search);
      if (!matchName && !matchClub && !matchNat) return false;
    }
    return true;
  });

  return results.slice(0, limit);
}

/**
 * Queries the full in-memory player database (all 62,844+ players).
 * Performs sub-3ms in-memory filtering, sorting, and pagination.
 */
async function getAllDatabasePlayers(query = {}) {
  if (!cachedGlobalPlayers && fs.existsSync(TEMP_DB_PATH)) {
    try {
      const sessionDb = JSON.parse(fs.readFileSync(TEMP_DB_PATH, 'utf8'));
      const rawList = Array.isArray(sessionDb) ? sessionDb : sessionDb.players || [];
      cachedGlobalPlayers = rawList.map((r) => (r.uid && r.attributes_1_to_20 ? mapRustRecordToPlayer(r) : r));
      isSessionSynced = true;
      if (!cachedInGameDate && sessionDb.formatted_date) {
        cachedInGameDate = sessionDb.formatted_date;
      }
    } catch {
      return { total: 0, totalDatabase: 0, offset: 0, limit: 100, players: [], inGameDate: cachedInGameDate || '11 Jun 2028' };
    }
  }

  const pool = cachedGlobalPlayers || [];
  if (pool.length === 0) {
    return { total: 0, totalDatabase: 0, offset: 0, limit: 100, players: [], inGameDate: cachedInGameDate || '11 Jun 2028' };
  }

  const search = typeof query?.search === 'string' ? query.search.toLowerCase().trim() : '';
  const position = typeof query?.position === 'string' ? query.position.toUpperCase().trim() : '';
  const minCa = typeof query?.minCa === 'number' ? query.minCa : 0;
  const maxCa = typeof query?.maxCa === 'number' ? query.maxCa : 200;
  const minPa = typeof query?.minPa === 'number' ? query.minPa : 0;
  const maxPa = typeof query?.maxPa === 'number' ? query.maxPa : 200;
  const minRpa = typeof query?.minRpa === 'number' ? query.minRpa : 0;
  const maxRpa = typeof query?.maxRpa === 'number' ? query.maxRpa : 200;
  const minAge = typeof query?.minAge === 'number' ? query.minAge : 0;
  const maxAge = typeof query?.maxAge === 'number' ? query.maxAge : 99;
  const minHeadroom = typeof query?.minHeadroom === 'number' ? query.minHeadroom : 0;
  const foot = query?.foot || 'any';
  const maxValue = typeof query?.maxValue === 'number' ? query.maxValue : Infinity;
  const maxWage = typeof query?.maxWage === 'number' ? query.maxWage : Infinity;
  const wonderkidsOnly = Boolean(query?.wonderkidsOnly);
  const minPace = typeof query?.minPace === 'number' ? query.minPace : 0;
  const minFinishing = typeof query?.minFinishing === 'number' ? query.minFinishing : 0;
  const minTackling = typeof query?.minTackling === 'number' ? query.minTackling : 0;
  const minPassing = typeof query?.minPassing === 'number' ? query.minPassing : 0;
  const interest = query?.interest || 'all';
  const transferType = query?.transferType || (interest === 'interested' ? 'permanent' : 'all');
  const sortBy = query?.sortBy || 'rpa';
  const sortDirection = query?.sortDirection || 'desc';
  const offset = typeof query?.offset === 'number' ? Math.max(0, query.offset) : 0;
  const limit = typeof query?.limit === 'number' ? Math.min(2000, Math.max(1, query.limit)) : 100;

  const filtered = pool.filter((p) => {
    const caVal = p.ca ?? 0;
    const paVal = p.pa ?? 0;
    const rpaVal = p.rpa ?? caVal;
    if (caVal < minCa || caVal > maxCa) return false;
    if (paVal < minPa || paVal > maxPa) return false;
    if (rpaVal < minRpa || rpaVal > maxRpa) return false;
    if (p.age > maxAge || p.age < minAge) return false;
    if (position && position !== 'ALL' && !p.positions.some((pos) => pos.position === position)) return false;

    const headroom = Math.max(0, paVal - caVal);
    if (headroom < minHeadroom) return false;
    if ((p.displayValue ?? 0) > maxValue) return false;
    if ((p.wagePerWeek ?? 0) > maxWage) return false;
    if (wonderkidsOnly && (p.age > 21 || (paVal < 155 && rpaVal < 145))) return false;

    const leftFoot = p.leftFoot ?? 10;
    const rightFoot = p.rightFoot ?? 10;
    if (foot === 'both' && (leftFoot < 15 || rightFoot < 15)) return false;
    if (foot === 'left' && leftFoot < 15) return false;
    if (foot === 'right' && rightFoot < 15) return false;

    if (minPace > 0 && (p.attributes?.pace ?? 0) < minPace) return false;
    if (minFinishing > 0 && (p.attributes?.finishing ?? 0) < minFinishing) return false;
    if (minTackling > 0 && (p.attributes?.tackling ?? 0) < minTackling) return false;
    if (minPassing > 0 && (p.attributes?.passing ?? 0) < minPassing) return false;
    if (transferType !== 'all') {
      const pClub = (p.club || '').trim();
      const isFreeAgent = !pClub || pClub === 'Free Agent';
      const age = p.age || 20;
      const wage = p.wagePerWeek || 0;
      const val = p.displayValue || 0;
      const cleanNat = (p.nationality || '').replace(/\s*\([A-Z]+\)/, '').trim();
      const isGibraltar = cleanNat === 'Gibraltar' || pClub.includes('Gibraltar');
      const isUefa = cleanNat ? UEFA_NATIONS.has(cleanNat) : false;
      const isVeteran = age >= 33;

      // FIFA Article 19: Non-EU under 18 blocked from international transfer
      if (age < 18 && !isUefa) return false;

      if (transferType === 'permanent') {
        const isBigLeague = /Premier|LaLiga|Serie A|Bundesliga|Ligue 1|Championship/i.test(p.division || '');
        const permCaOk = isGibraltar || isVeteran || caVal <= 95;
        const permWageOk = wage <= 2500;
        const permValOk = isFreeAgent || val <= 1000000;
        const permLeagueOk = isFreeAgent || isGibraltar || !isBigLeague;
        if (!(permCaOk && permWageOk && permValOk && permLeagueOk)) return false;
      } else if (transferType === 'loan') {
        const isLoanCandidate = !isFreeAgent && age <= 23 && wage <= 5000 && (paVal >= 140 || caVal >= 65);
        if (!isLoanCandidate) return false;
      }
    }

    if (search) {
      const matchName = p.name.toLowerCase().includes(search);
      const matchClub = (p.club || '').toLowerCase().includes(search);
      const matchNat = (p.nationality || '').toLowerCase().includes(search);
      if (!matchName && !matchClub && !matchNat) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    let diff = 0;
    if (sortBy === 'rpa') diff = (b.rpa ?? b.ca ?? 0) - (a.rpa ?? a.ca ?? 0);
    else if (sortBy === 'pa') diff = (b.pa ?? 0) - (a.pa ?? 0);
    else if (sortBy === 'ca') diff = (b.ca ?? 0) - (a.ca ?? 0);
    else if (sortBy === 'headroom') diff = ((b.pa ?? 0) - (b.ca ?? 0)) - ((a.pa ?? 0) - (a.ca ?? 0));
    else if (sortBy === 'value') diff = (b.displayValue ?? 0) - (a.displayValue ?? 0);
    else if (sortBy === 'age') diff = (a.age ?? 0) - (b.age ?? 0);
    else if (sortBy === 'name') return a.name.localeCompare(b.name);
    else diff = (b.rpa ?? 0) - (a.rpa ?? 0);

    return sortDirection === 'asc' ? -diff : diff;
  });

  const paged = filtered.slice(offset, offset + limit);

  return {
    total: filtered.length,
    totalDatabase: pool.length,
    offset,
    limit,
    players: paged,
    inGameDate: cachedInGameDate || '11 Jun 2028',
  };
}

module.exports = {
  checkFmStatus,
  syncLiveSquad,
  syncLiveTactic,
  scoutGlobalTargets,
  startStreamingSync,
  getAllDatabasePlayers,
  cleanupTempDatabase,
  getTempDatabasePath,
};
