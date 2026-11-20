import koffi from 'koffi';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

console.log('================================================================');
console.log('      FM24 GLOBAL PLAYER DATABASE DUMPER (ALL PLAYERS)          ');
console.log('================================================================\n');

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const MBI = koffi.struct('MEMORY_BASIC_INFORMATION', {
  BaseAddress: 'intptr',
  AllocationBase: 'intptr',
  AllocationProtect: 'uint32',
  Alignment1: 'uint16',
  RegionSize: 'size_t',
  State: 'uint32',
  Protect: 'uint32',
  Type: 'uint32',
  Alignment2: 'uint32',
});
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ MEMORY_BASIC_INFORMATION *', 'size_t']);

// 1. Detect fm.exe PID
let pid = null;
try {
  const stdout = execSync('tasklist /FI "IMAGENAME eq fm.exe" /FO CSV /NH', { encoding: 'utf8' });
  const line = stdout.split('\n')[0];
  if (line && line.includes('fm.exe')) {
    const parts = line.split(',');
    if (parts.length >= 2) {
      pid = parseInt(parts[1].replace(/"/g, '').trim(), 10);
    }
  }
} catch {
  // Ignore
}

if (!pid) {
  console.error('❌ FM24 TIDAK DITEMUKAN. Pastikan game FM24 sedang berjalan.');
  process.exit(1);
}

console.log(`✅ FM24 Terdeteksi! PID: ${pid}`);
const hProcess = openProcess(0x0410, false, pid);
if (!hProcess) {
  console.error('❌ Gagal membuka handle proses fm.exe');
  process.exit(1);
}

function readMemoryBuffer(addr, size) {
  const buf = Buffer.alloc(size);
  const bytesRead = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, bytesRead)) {
    return buf;
  }
  return null;
}

const POS_NAMES = [
  'GK', 'DC', 'DL', 'DC', 'DR', 'WBL', 'WBR', 'DM', 'ML', 'MC', 'MR', 'AML', 'AMC', 'AMR', 'STC'
];

console.log('⏳ Memulai pemindaian memori menyeluruh ke seluruh heap FM24...');
const startTime = Date.now();

const playersMap = new Map();
let addr = 0n;
let enzoHit = null;

while (addr < 0x7fffffffffffn) {
  const mbi = {};
  const res = virtualQueryEx(hProcess, addr, mbi, koffi.sizeof(MBI));
  if (!res) break;

  const baseAddr = BigInt(mbi.BaseAddress);
  const size = Number(mbi.RegionSize);

  // Scan committed heap pages
  if (mbi.State === 0x1000 && (mbi.Protect === 0x04 || mbi.Protect === 0x02) && size >= 4096 && size <= 30 * 1024 * 1024) {
    const buf = readMemoryBuffer(baseAddr, Math.min(size, 8 * 1024 * 1024));
    if (buf) {
      for (let i = 0; i < buf.length - 8; i += 8) {
        const ptr = buf.readBigUInt64LE(i);
        // Player pointers are located in 0xa0000000..0xd5000000 range
        if (ptr > 0xa0000000n && ptr < 0xd5000000n && (ptr & 0x7n) === 0n) {
          const personBase = ptr - 0xa0n;
          const key = personBase.toString();
          if (!playersMap.has(key)) {
            const pBuf = readMemoryBuffer(personBase, 0x100);
            if (pBuf) {
              const ca = pBuf.readUInt16LE(0x28);
              const pa = pBuf.readUInt16LE(0x2a);
              const condition = pBuf.readUInt16LE(0x26);
              if (ca > 0 && ca <= 200 && pa >= ca && pa <= 200) {
                const namePtr = pBuf.readBigUInt64LE(0xe8);
                if (namePtr > 0x10000000n && namePtr < 0x7fffffffffffn) {
                  const nBuf = readMemoryBuffer(namePtr, 64);
                  if (nBuf) {
                    const nameLen = nBuf.readUInt32LE(0);
                    if (nameLen >= 3 && nameLen <= 50) {
                      const fullName = nBuf.subarray(4, 4 + nameLen).toString('utf8');
                      // Only keep genuine names (avoid UI/debug strings)
                      if (!fullName.includes('http') && !fullName.includes('.png') && !fullName.includes('/')) {
                        const positions = [];
                        for (let p = 0; p < Math.min(POS_NAMES.length, 15); p++) {
                          const famScore = pBuf.readUInt8(0x30 + p);
                          if (famScore >= 18) {
                            positions.push(POS_NAMES[p]);
                          }
                        }

                        const entry = {
                          name: fullName,
                          ca,
                          pa,
                          condition: Math.round(condition / 100),
                          positions: positions.length > 0 ? positions.join(', ') : 'MC',
                          address: `0x${personBase.toString(16)}`,
                        };

                        playersMap.set(key, entry);

                        // Check if this is Enzo Le Fée
                        const lower = fullName.toLowerCase();
                        if (lower.includes('le fée') || lower.includes('le fee') || lower.includes('enzo le')) {
                          enzoHit = entry;
                          console.log(`\n⭐ TARGET DITEMUKAN: ${fullName} (CA: ${ca} / PA: ${pa}) di ${entry.address}`);
                        }

                        if (playersMap.size % 2000 === 0) {
                          console.log(`   Sudah memparsing ${playersMap.size} pemain (${((Date.now() - startTime)/1000).toFixed(1)}s)...`);
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  addr = baseAddr + BigInt(mbi.RegionSize);
}

closeHandle(hProcess);

const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
console.log(`\n🎉 SELESAI! Berhasil memparsing ${playersMap.size} pemain dalam ${elapsed} detik.`);

// Sort players by CA descending
const sortedPlayers = Array.from(playersMap.values()).sort((a, b) => b.ca - a.ca);

// Write to Markdown file
const mdPath = path.join(process.cwd(), 'ALL_PLAYERS_INDEX.md');
console.log(`\n⏳ Menulis seluruh daftar pemain ke file Markdown: ${mdPath}...`);

const writeStream = fs.createWriteStream(mdPath, { encoding: 'utf8' });
writeStream.write('# FM24 Live Database - Index Seluruh Pemain Nyata\n\n');
writeStream.write(`* **Total Pemain Terdata**: ${sortedPlayers.length}\n`);
writeStream.write(`* **Waktu Ekstraksi**: ${new Date().toISOString()}\n\n`);

if (enzoHit) {
  writeStream.write('## ⭐ Pemain Target Pilihan User\n');
  writeStream.write(`* **Nama**: **${enzoHit.name}**\n`);
  writeStream.write(`* **CA / PA**: **${enzoHit.ca} / ${enzoHit.pa}**\n`);
  writeStream.write(`* **Kondisi**: **${enzoHit.condition}%**\n`);
  writeStream.write(`* **Posisi**: **${enzoHit.positions}**\n`);
  writeStream.write(`* **Alamat Memori**: \`${enzoHit.address}\`\n\n`);
  writeStream.write('---\n\n');
}

writeStream.write('## Daftar Seluruh Pemain (Diurutkan dari CA Tertinggi)\n\n');
writeStream.write('| No | Nama Pemain | Posisi | CA / PA | Kondisi | Alamat Memori (Pointer) |\n');
writeStream.write('|:---:|---|:---:|:---:|:---:|---|\n');

for (let i = 0; i < sortedPlayers.length; i++) {
  const p = sortedPlayers[i];
  writeStream.write(`| ${i + 1} | ${p.name} | ${p.positions} | ${p.ca} / ${p.pa} | ${p.condition}% | \`${p.address}\` |\n`);
}

writeStream.end(() => {
  console.log(`✅ File Markdown sukses dibuat: ${mdPath}`);
  console.log(`Ukuran file: ${(fs.statSync(mdPath).size / 1024 / 1024).toFixed(2)} MB`);
});
