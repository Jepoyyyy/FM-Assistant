/**
 * FM24 Live Memory Player Modifier
 * Modifies Home Grown Status (HGC & HGN) and Nationalities (Primary & Second) in live RAM.
 *
 * Usage:
 *   bun scripts/fm_player_modifier.mjs <UID1> <UID2> ...
 *   node scripts/fm_player_modifier.mjs <UID1> <UID2> ...
 */

import koffi from 'koffi';
import { execSync } from 'child_process';

// Win32 API Bindings via Koffi
const kernel32 = koffi.load('kernel32.dll');
const psapi = koffi.load('psapi.dll');

const PROCESS_VM_READ = 0x0010;
const PROCESS_VM_WRITE = 0x0020;
const PROCESS_VM_OPERATION = 0x0008;
const PROCESS_QUERY_INFORMATION = 0x0400;

const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const writeProcessMemory = kernel32.func('WriteProcessMemory', 'bool', ['intptr', 'intptr', 'uint8_t *', 'size_t', '_Out_ size_t *']);
const enumProcessModulesEx = psapi.func('EnumProcessModulesEx', 'bool', ['intptr', '_Out_ intptr *', 'uint32', '_Out_ uint32 *', 'uint32']);

// Known Builds & Global Table RVAs
const KNOWN_BUILDS = [
  { name: 'FM 24.4.2 / 24.4.1 (Steam)', rva: 0x642ec80n },
  { name: 'FM 24.4.1 (Epic)', rva: 0x6458720n },
  { name: 'FM 24.4.1 (GamePass)', rva: 0x63c8a60n },
  { name: 'FM 24.2.0 (Steam)', rva: 0x642cc70n },
  { name: 'FM 24.3.0 (Steam)', rva: 0x642ec80n },
];

// Relation Flags Constants
const FLAG_HGN = 0xff00ff0146080000n;        // Trained in nation 15-21 (0x01)
const FLAG_HGC = 0xff00ff0148010000n;        // Trained at club 15-21 (0x01)
const FLAG_2NDNAT = 0xff00506409080000n;     // Second nationality 100% citizenship
const FLAG_AFFIL_HGC = 0xff0b1a036a010000n;  // Club affiliate homegrown (0x03)

function findFmProcess() {
  try {
    const stdout = execSync('tasklist /FI "IMAGENAME eq fm.exe" /FO CSV /NH', { encoding: 'utf8' });
    const lines = stdout.split('\n').filter(l => l.includes('fm.exe'));
    if (lines.length > 0) {
      const parts = lines[0].split(',');
      if (parts.length >= 2) {
        const pid = parseInt(parts[1].replace(/"/g, '').trim(), 10);
        if (!isNaN(pid)) return pid;
      }
    }
  } catch (err) {
    // ignore
  }
  return null;
}

function createMemoryHelper(hProcess) {
  const br = [0];
  const bw = [0];

  return {
    readU64(addr) {
      if (!addr || addr < 0x10000n) return 0n;
      const buf = Buffer.alloc(8);
      if (!readProcessMemory(hProcess, addr, buf, 8, br)) return 0n;
      return buf.readBigUInt64LE(0);
    },
    readU32(addr) {
      if (!addr || addr < 0x10000n) return 0;
      const buf = Buffer.alloc(4);
      if (!readProcessMemory(hProcess, addr, buf, 4, br)) return 0;
      return buf.readUInt32LE(0);
    },
    readU16(addr) {
      if (!addr || addr < 0x10000n) return 0;
      const buf = Buffer.alloc(2);
      if (!readProcessMemory(hProcess, addr, buf, 2, br)) return 0;
      return buf.readUInt16LE(0);
    },
    readBuffer(addr, len) {
      const buf = Buffer.alloc(len);
      if (!readProcessMemory(hProcess, addr, buf, len, br)) return null;
      return buf;
    },
    readFmString(ptr) {
      if (!ptr || ptr < 0x10000000n || ptr > 0x7fffffffffffn) return '';
      const buf = Buffer.alloc(128);
      if (!readProcessMemory(hProcess, ptr, buf, 128, br)) return '';
      const len = buf.readUInt32LE(0);
      if (len > 0 && len < 120) {
        return buf.slice(4, 4 + len).toString('utf8');
      }
      return '';
    },
    writeU64(addr, val) {
      const buf = Buffer.alloc(8);
      buf.writeBigUInt64LE(val, 0);
      return writeProcessMemory(hProcess, addr, buf, 8, bw) && bw[0] === 8;
    },
    writeU16(addr, val) {
      const buf = Buffer.alloc(2);
      buf.writeUInt16LE(val, 0);
      return writeProcessMemory(hProcess, addr, buf, 2, bw) && bw[0] === 2;
    },
    writeBuffer(addr, buf) {
      if (!addr || addr < 0x10000n) return false;
      return writeProcessMemory(hProcess, addr, buf, buf.length, bw) && bw[0] === buf.length;
    }
  };
}

function levenshtein(a, b) {
  const al = a.length, bl = b.length;
  if (!al) return bl;
  if (!bl) return al;
  const row = [];
  for (let i = 0; i <= bl; i++) row[i] = i;
  for (let i = 1; i <= al; i++) {
    let prev = i;
    for (let j = 1; j <= bl; j++) {
      let val;
      if (a[i - 1] === b[j - 1]) val = row[j - 1];
      else val = Math.min(row[j - 1] + 1, prev + 1, row[j] + 1);
      row[j - 1] = prev;
      prev = val;
    }
    row[bl] = prev;
  }
  return row[bl];
}

function resolveVector(mem, tableBase, offset) {
  const ptr1 = mem.readU64(tableBase + offset);
  if (!ptr1 || ptr1 < 0x10000n || ptr1 > 0x7fffffffffffn) return null;
  const vecAddr = mem.readU64(ptr1 + 0x80n);
  if (!vecAddr || vecAddr < 0x10000n || vecAddr > 0x7fffffffffffn) return null;
  const vStart = mem.readU64(vecAddr);
  const vEnd = mem.readU64(vecAddr + 8n);
  if (!vStart || !vEnd || vEnd < vStart || (vEnd - vStart) % 8n !== 0n) return null;
  const count = Number((vEnd - vStart) / 8n);
  return { vecAddr, vStart, vEnd, count };
}

async function main() {
  console.log('====================================================');
  console.log('       FM24 LIVE MEMORY PLAYER MODIFIER TOOL        ');
  console.log('    Home-Grown (HGC/HGN) & Nationality Patch Engine ');
  console.log('====================================================\n');

  // 1. Detect Process
  const pid = findFmProcess();
  if (!pid) {
    console.error('[ERROR] Proses "fm.exe" tidak ditemukan. Pastikan FM24 sedang berjalan!');
    process.exit(1);
  }
  console.log(`[INFO] Menemukan fm.exe aktif pada PID: ${pid}`);

  const hProcess = openProcess(PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION, false, pid);
  if (!hProcess || hProcess === 0) {
    console.error('[ERROR] Gagal membuka proses dengan hak tulis. Harap jalankan terminal sebagai Administrator!');
    process.exit(1);
  }

  const mem = createMemoryHelper(hProcess);

  // 2. Resolve Module Base
  const hMods = [0];
  const cbNeeded = [0];
  enumProcessModulesEx(hProcess, hMods, 8, cbNeeded, 0x03);
  const moduleBase = BigInt(hMods[0]);
  console.log(`[INFO] Module Base: 0x${moduleBase.toString(16)}`);

  // 3. Resolve Build and Vectors
  let activeBuild = null;
  let peopleVec = null;
  let nationsVec = null;
  let clubsVec = null;
  let tableBase = 0n;

  for (const b of KNOWN_BUILDS) {
    const tBase = moduleBase + b.rva;
    const cont = resolveVector(mem, tBase, -0xc0n + 0x130n);
    const pVec = resolveVector(mem, tBase, -0xc0n + 0x178n);
    if (cont && cont.count === 7 && pVec && pVec.count > 1000) {
      activeBuild = b;
      peopleVec = pVec;
      tableBase = tBase;
      nationsVec = resolveVector(mem, tBase, -0xc0n + 0x138n);
      clubsVec = resolveVector(mem, tBase, -0xc0n + 0x120n);
      break;
    }
  }

  if (!activeBuild || !peopleVec) {
    console.error('[ERROR] Gagal mendeteksi Global Table RVA FM24 yang cocok!');
    closeHandle(hProcess);
    process.exit(1);
  }

  console.log(`[INFO] Versi Game Terdeteksi: ${activeBuild.name}`);
  console.log(`[INFO] Jumlah Orang di Database: ${peopleVec.count.toLocaleString()} orang\n`);

  // Resolve Gibraltar Nation Pointer & Europa FC Club Pointer
  let gibraltarNationPtr = 0n;
  if (nationsVec) {
    const rawNatBuf = mem.readBuffer(nationsVec.vStart, nationsVec.count * 8);
    if (rawNatBuf) {
      for (let i = 0; i < nationsVec.count; i++) {
        const nPtr = rawNatBuf.readBigUInt64LE(i * 8);
        if (nPtr < 0x10000000n) continue;
        const namePtr = mem.readU64(nPtr + 0x18n);
        const nName = mem.readFmString(namePtr);
        if (nName === 'Gibraltar') {
          gibraltarNationPtr = nPtr;
          break;
        }
      }
    }
  }
  if (!gibraltarNationPtr) gibraltarNationPtr = 0x8fc68000n;

  let europaClubPtr = 0n;
  if (clubsVec) {
    const rawClubBuf = mem.readBuffer(clubsVec.vStart, clubsVec.count * 8);
    if (rawClubBuf) {
      for (let i = 0; i < clubsVec.count; i++) {
        const cPtr = rawClubBuf.readBigUInt64LE(i * 8);
        if (cPtr < 0x10000000n) continue;
        const cNamePtr = mem.readU64(cPtr + 0xc0n);
        if (cNamePtr > 0x10000000n && mem.readFmString(cNamePtr) === 'Europa FC') {
          europaClubPtr = cPtr;
          break;
        }
      }
    }
  }
  if (!europaClubPtr) europaClubPtr = 0x5d92b700n;

  // 4. Target UIDs & Optional Arguments
  let targetPa = null;
  const paIdx = process.argv.indexOf('--pa');
  if (paIdx !== -1 && paIdx + 1 < process.argv.length) {
    targetPa = parseInt(process.argv[paIdx + 1], 10);
    process.argv.splice(paIdx, 2);
  }

  const gibraltarOnly = process.argv.some(arg => /--gibraltar-only|--pure-gibraltar|--remove-other-nats|--remove-2nd-nat/i.test(arg));
  const europaHg = process.argv.some(arg => /--europa-hg|--hg-europa/i.test(arg));

  const rawArgTokens = process.argv.slice(2)
    .filter(a => !a.startsWith('--'))
    .flatMap(s => s.replace(/uid\s*=\s*/gi, '').split(/[,; ]+/))
    .map(s => s.trim())
    .filter(Boolean);

  let targetUids = [];
  let unmatchedRawTokens = [];

  if (rawArgTokens.length === 0) {
    targetUids = [
      2002087458, // Niilo Tarvajärvi
      2000184652, // Tommaso Ravaglioli
      2000311178, // Beto
      2002076797, // Edoardo Tartaglia
      2002087328, // Cameron Williams
      2002090126, // Noah Karamoko
      2002090372, // Thomas Artic
      2002116770, // Joshua Dago
      2002120121, // Billy-Paul Mavudia
    ];
    console.log(`[INFO] Tidak ada argumen UID yang diberikan. Menggunakan default 9 pemain skuad: [${targetUids.join(', ')}]`);
  } else {
    for (const tok of rawArgTokens) {
      const parsed = parseInt(tok, 10);
      if (!isNaN(parsed) && parsed > 0 && parsed <= 0xFFFFFFFF) {
        targetUids.push(parsed);
      } else {
        unmatchedRawTokens.push(tok);
      }
    }
    console.log(`[INFO] Target UID: [${rawArgTokens.join(', ')}] (Gibraltar Only: ${gibraltarOnly})`);
  }

  const targetSet = new Set(targetUids);

  // 5. Scan PeopleVector
  console.log('[WAIT] Memindai memori PeopleVector untuk menemukan pemain target...');
  const rawPtrBuf = mem.readBuffer(peopleVec.vStart, peopleVec.count * 8);
  if (!rawPtrBuf) {
    console.error('[ERROR] Gagal membaca buffer PeopleVector!');
    closeHandle(hProcess);
    process.exit(1);
  }

  const foundPlayers = [];
  const scannedCandidates = [];

  for (let i = 0; i < peopleVec.count; i++) {
    const personPtr = rawPtrBuf.readBigUInt64LE(i * 8);
    if (personPtr < 0x10000000n || personPtr > 0x7fffffffffffn) continue;

    const uid = mem.readU32(personPtr + 0x0cn);
    if (targetSet.has(uid)) {
      foundPlayers.push({ uid, personPtr });
    }
    if (unmatchedRawTokens.length > 0 || foundPlayers.length < targetSet.size) {
      if (uid >= 10000000) {
        const sub80 = mem.readU64(personPtr + 0x80n);
        if (sub80 > 0x10000000n) {
          scannedCandidates.push({ uid, personPtr });
        }
      }
    }
  }

  // Fuzzy resolve for any missing or unmatched UID tokens
  const foundUidSet = new Set(foundPlayers.map(p => p.uid));
  const missingTokens = [
    ...targetUids.filter(u => !foundUidSet.has(u)).map(u => u.toString()),
    ...unmatchedRawTokens
  ];

  for (const mTok of missingTokens) {
    let best = null;
    let bestDist = Infinity;

    let normalizedTok = mTok;
    if (mTok.startsWith('20002') && mTok.length === 11) {
      normalizedTok = '2002' + mTok.slice(5);
    }
    const normParsed = parseInt(normalizedTok, 10);

    for (const cand of scannedCandidates) {
      if (normParsed === cand.uid) {
        best = cand;
        bestDist = 0;
        break;
      }
      const uidStr = cand.uid.toString();
      const dist = levenshtein(mTok, uidStr);
      if (dist < bestDist) {
        bestDist = dist;
        best = cand;
      }
      const normDist = levenshtein(normalizedTok, uidStr);
      if (normDist < bestDist) {
        bestDist = normDist;
        best = cand;
      }
    }

    if (best && bestDist <= 2 && !foundUidSet.has(best.uid)) {
      foundPlayers.push(best);
      foundUidSet.add(best.uid);
      console.log(`[AUTO-RESOLVE] Input token "${mTok}" berhasil di-resolve ke UID valid: ${best.uid} (edit dist: ${bestDist})`);
    }
  }

  console.log(`[INFO] Ditemukan ${foundPlayers.length} pemain target di live RAM.\n`);

  // 6. Process Each Player
  const report = [];

  for (const item of foundPlayers) {
    const { uid, personPtr } = item;
    const pBuf = mem.readBuffer(personPtr, 0x16c);
    if (!pBuf) continue;

    // Resolve Name
    const directNamePtr = pBuf.readBigUInt64LE(0x48);
    const firstEntryPtr = pBuf.readBigUInt64LE(0x58);
    const lastEntryPtr = pBuf.readBigUInt64LE(0x60);
    const commonEntryPtr = pBuf.readBigUInt64LE(0x68);

    const fPtr = mem.readU64(firstEntryPtr);
    const lPtr = mem.readU64(lastEntryPtr);
    const cPtr = commonEntryPtr > 0x1000000n ? mem.readU64(commonEntryPtr) : 0n;

    const first = fPtr ? mem.readFmString(fPtr) : '';
    const last = lPtr ? mem.readFmString(lPtr) : '';
    const common = cPtr ? mem.readFmString(cPtr) : '';
    const name = common || (first || last ? `${first} ${last}`.trim() : mem.readFmString(directNamePtr)) || `UID: ${uid}`;

    // Resolve Current Nationality
    const currentNationPtr = pBuf.readBigUInt64LE(0x70);
    const currentNationName = mem.readFmString(mem.readU64(currentNationPtr + 0x18n));

    // Resolve Club & Club's Nation
    const contractPtr = pBuf.readBigUInt64LE(0xc8);
    let clubPtr = 0n;
    let clubName = 'Unknown Club';
    let targetNationPtr = 0n;
    let targetNationName = 'Unknown Nation';

    if (contractPtr > 0x10000000n) {
      const teamPtr = mem.readU64(contractPtr + 0x10n);
      if (teamPtr > 0x10000000n) {
        clubPtr = mem.readU64(teamPtr + 0x30n);
        if (clubPtr > 0x10000000n) {
          clubName = mem.readFmString(mem.readU64(clubPtr + 0xc0n)) || clubName;
          targetNationPtr = mem.readU64(clubPtr + 0xd8n) || mem.readU64(clubPtr + 0xe8n);
          if (targetNationPtr > 0x10000000n) {
            targetNationName = mem.readFmString(mem.readU64(targetNationPtr + 0x18n));
          }
        }
      }
    }

    if (gibraltarOnly) {
      targetNationPtr = gibraltarNationPtr;
      targetNationName = 'Gibraltar';
      if (!clubPtr) clubPtr = europaClubPtr;
    } else if (europaHg) {
      targetNationPtr = gibraltarNationPtr;
      targetNationName = 'Gibraltar';
      if (!europaClubPtr) {
        console.warn(`[WARN] Pointer Europa FC tidak ditemukan untuk ${name}. Dilewati.`);
        continue;
      }
    } else {
      if (!clubPtr || !targetNationPtr) {
        console.warn(`[WARN] Pemain ${name} tidak memiliki klub aktif atau pointer negara klub tidak valid. Dilewati.`);
        continue;
      }
    }

    // Determine birth/orig nation: if current nation is already club nation, try to retain existing 2ndNat
    const origNationPtr = currentNationPtr === targetNationPtr ? currentNationPtr : currentNationPtr;

    // Resolve Vec1 (Relations Buffer at +0x80)
    const sub80 = pBuf.readBigUInt64LE(0x80);
    let vec1Start = 0n;
    let vec1End = 0n;
    let elementCount = 0;

    if (sub80 > 0x10000000n) {
      vec1Start = mem.readU64(sub80);
      vec1End = mem.readU64(sub80 + 8n);
      elementCount = Number((vec1End - vec1Start) / 16n);
    }

    if (!vec1Start || elementCount < 2) {
      console.warn(`[WARN] Vec1 Relations buffer untuk ${name} tidak valid. Dilewati.`);
      continue;
    }

    const vBuf = mem.readBuffer(vec1Start, elementCount * 16);
    if (!vBuf) continue;

    if (gibraltarOnly) {
      console.log(`[PATCHING - GIBRALTAR ONLY] ${name} (UID: ${uid}) | Klub: ${clubName} | Hapus kewarganegaraan non-Gibraltar...`);

      // 1. Primary Nationality -> Gibraltar
      const wNat = mem.writeU64(personPtr + 0x70n, gibraltarNationPtr);

      // 2. Adjust Contract Dates -> 2023
      let wDates = true;
      if (contractPtr > 0x10000000n) {
        wDates = wDates && mem.writeU16(contractPtr + 0x3en, 2023);
        wDates = wDates && mem.writeU16(contractPtr + 0x46n, 2023);
      }
      wDates = wDates && mem.writeU16(personPtr + 0x14en, 2023);
      wDates = wDates && mem.writeU16(personPtr + 0x152n, 2023);

      // 3. Compact & Filter Vec1 Relations
      const keptEntries = [];
      let hasGibHgn = false;
      let hasHgc = false;
      const activeClubPtr = clubPtr || europaClubPtr;
      const targetHgcClubPtr = europaHg ? europaClubPtr : activeClubPtr;
      const targetHgcClubName = europaHg ? 'Europa FC' : (clubName || 'Europa FC');

      for (let s = 0; s < elementCount; s++) {
        const off = s * 16;
        const ptr = vBuf.readBigUInt64LE(off);
        const flags = vBuf.readBigUInt64LE(off + 8);
        const relType = Number((flags >> 16n) & 0xFFFFn);

        // Discard any second nationality (0x0908)
        if (relType === 0x0908) {
          const secName = mem.readFmString(mem.readU64(ptr + 0x18n));
          console.log(`  [-] Dihapus Second Nationality (0x0908): ${secName || ('0x' + ptr.toString(16))}`);
          continue;
        }

        // Trained in Nation (0x4608)
        if (relType === 0x4608) {
          if (ptr === gibraltarNationPtr) {
            hasGibHgn = true;
            keptEntries.push({ ptr, flags: FLAG_HGN });
          } else {
            const foreignNat = mem.readFmString(mem.readU64(ptr + 0x18n));
            console.log(`  [-] Dihapus foreign HGN (0x4608): ${foreignNat || ('0x' + ptr.toString(16))}`);
          }
          continue;
        }

        // Trained at Club (0x4801)
        if (relType === 0x4801) {
          if (!hasHgc) {
            hasHgc = true;
            keptEntries.push({ ptr: targetHgcClubPtr, flags: FLAG_HGC });
          }
          continue;
        }

        // Discard foreign nation references (0x6808 caps / eligibility, etc.)
        if (ptr > 0x10000000n && ptr !== gibraltarNationPtr && ptr !== activeClubPtr && ptr !== targetHgcClubPtr) {
          const natStr = mem.readFmString(mem.readU64(ptr + 0x18n));
          const natCode = mem.readFmString(mem.readU64(ptr + 0x28n));
          if (natStr && natCode && natCode.length === 3) {
            console.log(`  [-] Dihapus relasi negara asing: ${natStr} (${natCode}), relType: 0x${relType.toString(16)}`);
            continue;
          }
        }

        keptEntries.push({ ptr, flags });
      }

      // Ensure Gibraltar HGN exists
      if (!hasGibHgn) {
        keptEntries.push({ ptr: gibraltarNationPtr, flags: FLAG_HGN });
      }
      // Ensure Club HGC exists
      if (!hasHgc && targetHgcClubPtr) {
        keptEntries.push({ ptr: targetHgcClubPtr, flags: FLAG_HGC });
      }

      // Write kept entries
      const newBuf = Buffer.alloc(keptEntries.length * 16);
      for (let k = 0; k < keptEntries.length; k++) {
        newBuf.writeBigUInt64LE(keptEntries[k].ptr, k * 16);
        newBuf.writeBigUInt64LE(keptEntries[k].flags, k * 16 + 8);
      }
      mem.writeBuffer(vec1Start, newBuf);

      // Zero out trailing old slots
      if (elementCount > keptEntries.length) {
        const zeroLen = (elementCount - keptEntries.length) * 16;
        mem.writeBuffer(vec1Start + BigInt(keptEntries.length * 16), Buffer.alloc(zeroLen, 0));
      }

      // Update vEnd
      const newVEnd = vec1Start + BigInt(keptEntries.length * 16);
      mem.writeU64(sub80 + 8n, newVEnd);

      // 4. Potential Ability if requested
      let verifiedPa = undefined;
      if (targetPa !== null && targetPa >= 1 && targetPa <= 200) {
        const playerDataBase = personPtr - 0x278n;
        mem.writeU16(playerDataBase + 0x202n, targetPa);
        verifiedPa = mem.readU16(playerDataBase + 0x202n);
      }

      // Read back verification
      const verifiedPrimaryNat = mem.readFmString(mem.readU64(mem.readU64(personPtr + 0x70n) + 0x18n));
      let verifiedSecNat = '-';
      const chkBuf = mem.readBuffer(vec1Start, Number(newVEnd - vec1Start));
      if (chkBuf) {
        for (let s = 0; s < chkBuf.length / 16; s++) {
          const fl = chkBuf.readBigUInt64LE(s * 16 + 8);
          if (Number((fl >> 16n) & 0xFFFFn) === 0x0908) {
            verifiedSecNat = mem.readFmString(mem.readU64(chkBuf.readBigUInt64LE(s * 16) + 0x18n));
            break;
          }
        }
      }

      report.push({
        name,
        uid,
        club: clubName || 'Europa FC',
        primaryNat: verifiedPrimaryNat,
        secNat: verifiedSecNat,
        hgn: 'Gibraltar',
        hgc: targetHgcClubName,
        ...(verifiedPa !== undefined ? { newPA: verifiedPa } : {}),
        success: wNat && wDates && verifiedPrimaryNat === 'Gibraltar' && verifiedSecNat === '-'
      });
      continue;
    }

    // Find slots in Vec1 by relation tag masks:
    let hgnSlot = -1;
    let hgcSlot = -1;
    let secNatSlot = -1;
    let affilSlot = -1;
    let candidateOldClubSlot = -1;

    for (let s = 0; s < elementCount; s++) {
      const off = s * 16;
      const ptr = vBuf.readBigUInt64LE(off);
      const flags = vBuf.readBigUInt64LE(off + 8);
      const relType = Number((flags >> 16n) & 0xFFFFn);

      if (relType === 0x4608 && hgnSlot === -1) {
        hgnSlot = s; // Trained in nation relation
      } else if (relType === 0x4801 && hgcSlot === -1) {
        hgcSlot = s; // Trained at club relation
      } else if (relType === 0x0908 && secNatSlot === -1) {
        secNatSlot = s; // Second nationality relation
      } else if (relType === 0x6a01 && ptr === clubPtr) {
        affilSlot = s; // Current club affiliation
      } else if (relType === 0x6901) {
        candidateOldClubSlot = s; // Previous club relation that can be recycled into 2ndNat
      }
    }

    // Smart recycling of disposable relation slots (0x0103 / person-to-person or old club)
    const claimedSlots = new Set([hgnSlot, hgcSlot, secNatSlot, affilSlot].filter(s => s !== -1));

    // 0. Recycle for HGN if missing (needed in --europa-hg)
    if (hgnSlot === -1 && europaHg) {
      for (let s = 0; s < elementCount; s++) {
        if (claimedSlots.has(s)) continue;
        const off = s * 16;
        const flags = vBuf.readBigUInt64LE(off + 8);
        const relType = Number((flags >> 16n) & 0xFFFFn);
        if (relType === 0x0103 || relType === 0x6901) {
          hgnSlot = s;
          claimedSlots.add(s);
          break;
        }
      }
    }

    // 1. Recycle for HGC if missing
    if (hgcSlot === -1) {
      for (let s = 0; s < elementCount; s++) {
        if (claimedSlots.has(s)) continue;
        const off = s * 16;
        const flags = vBuf.readBigUInt64LE(off + 8);
        const relType = Number((flags >> 16n) & 0xFFFFn);
        if (relType === 0x0103 || relType === 0x6901) {
          hgcSlot = s;
          claimedSlots.add(s);
          break;
        }
      }
    }

    // 2. Recycle for Second Nationality if missing (skip in --europa-hg to preserve existing nationalities)
    if (!europaHg && secNatSlot === -1 && origNationPtr && origNationPtr !== targetNationPtr) {
      if (candidateOldClubSlot !== -1 && !claimedSlots.has(candidateOldClubSlot)) {
        secNatSlot = candidateOldClubSlot;
        claimedSlots.add(secNatSlot);
      } else {
        for (let s = 0; s < elementCount; s++) {
          if (claimedSlots.has(s)) continue;
          const off = s * 16;
          const flags = vBuf.readBigUInt64LE(off + 8);
          const relType = Number((flags >> 16n) & 0xFFFFn);
          if (relType === 0x0103) {
            secNatSlot = s;
            claimedSlots.add(s);
            break;
          }
        }
      }
    }

    // 3. Recycle for Club Affiliation if missing (skip in --europa-hg)
    if (!europaHg && affilSlot === -1) {
      for (let s = 0; s < elementCount; s++) {
        if (claimedSlots.has(s)) continue;
        const off = s * 16;
        const flags = vBuf.readBigUInt64LE(off + 8);
        const relType = Number((flags >> 16n) & 0xFFFFn);
        if (relType === 0x0103) {
          affilSlot = s;
          claimedSlots.add(s);
          break;
        }
      }
    }

    const targetHgcClubPtr = europaHg ? europaClubPtr : clubPtr;
    const modeLabel = europaHg ? 'EUROPA-HG' : 'PATCHING';
    console.log(`[${modeLabel}] ${name} (UID: ${uid}) | Klub: ${clubName} | Target HGN: ${targetNationName} | Target HGC: ${europaHg ? 'Europa FC' : clubName}`);

    // --- APPLY PATCHES ---
    // 1. Primary Nationality -> Target Club's Nation (skip in --europa-hg to preserve existing nationality)
    const wNat = europaHg ? true : mem.writeU64(personPtr + 0x70n, targetNationPtr);

    // 2. Adjust Contract Dates -> 3 years prior (2023) (skip in --europa-hg)
    let wDates = true;
    if (!europaHg) {
      if (contractPtr > 0x10000000n) {
        wDates = wDates && mem.writeU16(contractPtr + 0x3en, 2023);
        wDates = wDates && mem.writeU16(contractPtr + 0x46n, 2023);
      }
      wDates = wDates && mem.writeU16(personPtr + 0x14en, 2023);
      wDates = wDates && mem.writeU16(personPtr + 0x152n, 2023);
    }

    // 3. Patch HGN Slot (Trained in Nation: Club Nation 15-21)
    let wHgn = false;
    if (hgnSlot !== -1) {
      const slotAddr = vec1Start + BigInt(hgnSlot * 16);
      wHgn = mem.writeU64(slotAddr, targetNationPtr) && mem.writeU64(slotAddr + 8n, FLAG_HGN);
    }

    // 4. Patch HGC Slot (Trained at Club: Europa FC or Current Club 15-21)
    let wHgc = false;
    if (hgcSlot !== -1 && targetHgcClubPtr) {
      const slotAddr = vec1Start + BigInt(hgcSlot * 16);
      wHgc = mem.writeU64(slotAddr, targetHgcClubPtr) && mem.writeU64(slotAddr + 8n, FLAG_HGC);
    }

    // 5. Patch 2nd Nationality Slot (Birth Nation, skip in --europa-hg)
    let w2Nat = false;
    if (!europaHg && secNatSlot !== -1 && origNationPtr && origNationPtr !== targetNationPtr) {
      const slotAddr = vec1Start + BigInt(secNatSlot * 16);
      w2Nat = mem.writeU64(slotAddr, origNationPtr) && mem.writeU64(slotAddr + 8n, FLAG_2NDNAT);
    }

    // 6. Patch Club Affiliation Slot -> Homegrown status (0x03) (skip in --europa-hg)
    let wAffil = false;
    if (!europaHg && affilSlot !== -1) {
      const slotAddr = vec1Start + BigInt(affilSlot * 16);
      wAffil = mem.writeU64(slotAddr, clubPtr) && mem.writeU64(slotAddr + 8n, FLAG_AFFIL_HGC);
    }

    // 7. Patch Potential Ability (PA) if requested
    let verifiedPa = undefined;
    if (targetPa !== null && targetPa >= 1 && targetPa <= 200) {
      const playerDataBase = personPtr - 0x278n;
      mem.writeU16(playerDataBase + 0x202n, targetPa);
      verifiedPa = mem.readU16(playerDataBase + 0x202n);
    }

    // Read back verification
    const verifiedPrimaryNat = mem.readFmString(mem.readU64(mem.readU64(personPtr + 0x70n) + 0x18n));
    const verifiedSecNat = secNatSlot !== -1 ? mem.readFmString(mem.readU64(mem.readU64(vec1Start + BigInt(secNatSlot * 16)) + 0x18n)) : '-';
    const verifiedHgn = hgnSlot !== -1 ? mem.readFmString(mem.readU64(mem.readU64(vec1Start + BigInt(hgnSlot * 16)) + 0x18n)) : '-';
    const verifiedHgc = hgcSlot !== -1 ? mem.readFmString(mem.readU64(mem.readU64(vec1Start + BigInt(hgcSlot * 16)) + 0xc0n)) : '-';

    report.push({
      name,
      uid,
      club: clubName,
      primaryNat: verifiedPrimaryNat,
      secNat: verifiedSecNat,
      hgn: verifiedHgn,
      hgc: verifiedHgc,
      ...(verifiedPa !== undefined ? { newPA: verifiedPa } : {}),
      success: europaHg
        ? (wHgn && wHgc && verifiedHgn === 'Gibraltar' && verifiedHgc === 'Europa FC')
        : (wNat && wDates && (hgnSlot === -1 || wHgn) && (hgcSlot === -1 || wHgc))
    });
  }

  // 7. Output Final Report
  console.log('\n====================================================');
  console.log('              LAPORAN HASIL PATCHING                ');
  console.log('====================================================');
  console.table(report);

  console.log('\n[SELESAI] Silakan buka game FM24, tekan Spasi / Continue 1x, dan lakukan Save Game!');
  closeHandle(hProcess);
}

main().catch(err => {
  console.error('[FATAL ERROR]:', err);
});
