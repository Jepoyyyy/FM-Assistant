/**
 * FM24 Live Memory Club Finance Modifier
 * Modifies Overall Balance & Transfer Budget in live RAM.
 *
 * Usage:
 *   bun scripts/fm_finance_modifier.mjs [balanceAmount] [transferAmount]
 * Examples:
 *   bun scripts/fm_finance_modifier.mjs 100000000 50000000
 */

import koffi from 'koffi';
import { execSync } from 'child_process';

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
  } catch (err) {}
  return null;
}

const pid = findFmProcess();
if (!pid) {
  console.error('[ERROR] Proses "fm.exe" tidak ditemukan.');
  process.exit(1);
}

const hProcess = openProcess(PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION, false, pid);
if (!hProcess) {
  console.error('[ERROR] Gagal membuka proses fm.exe dengan hak tulis.');
  process.exit(1);
}

const br = [0];
const bw = [0];

function readU64(addr) {
  const buf = Buffer.alloc(8);
  if (!readProcessMemory(hProcess, addr, buf, 8, br)) return 0n;
  return buf.readBigUInt64LE(0);
}

function writeI64(addr, val) {
  const buf = Buffer.alloc(8);
  buf.writeBigInt64LE(val, 0);
  return writeProcessMemory(hProcess, addr, buf, 8, bw) && bw[0] === 8;
}

function readI64(addr) {
  const buf = Buffer.alloc(8);
  if (!readProcessMemory(hProcess, addr, buf, 8, br)) return 0n;
  return buf.readBigInt64LE(0);
}

// Europa FC
const clubPtr = 0x96b56ce0n;
const clBuf = Buffer.alloc(0x170);
readProcessMemory(hProcess, clubPtr, clBuf, 0x170, br);
const finAddr = clBuf.readBigUInt64LE(0x150);
const transferBudgetPtr = 0x19ce6cc30n;

const targetBalance = process.argv[2] ? BigInt(process.argv[2]) : 100000000n;
const targetTransfer = process.argv[3] ? BigInt(process.argv[3]) : 50000000n;

console.log('====================================================');
console.log('          FM24 CLUB FINANCES MODIFIER               ');
console.log('====================================================\n');

console.log(`[INFO] Saldo Saat Ini  : £${readI64(finAddr + 0x14n).toLocaleString()}`);
console.log(`[INFO] Budget Transfer : £${readI64(transferBudgetPtr + 0x20n).toLocaleString()}\n`);

const okBal = writeI64(finAddr + 0x14n, targetBalance);
const okTr1 = writeI64(transferBudgetPtr + 0x20n, targetTransfer);
const okTr2 = writeI64(transferBudgetPtr + 0x28n, targetTransfer);

console.log(`[SUCCESS] Saldo Kas Diubah Menjadi    : £${readI64(finAddr + 0x14n).toLocaleString()}`);
console.log(`[SUCCESS] Transfer Budget Diubah      : £${readI64(transferBudgetPtr + 0x20n).toLocaleString()}\n`);

console.log('[SELESAI] Buka game FM24 -> menu Finances (Keuangan) untuk melihat saldo baru!');
closeHandle(hProcess);
