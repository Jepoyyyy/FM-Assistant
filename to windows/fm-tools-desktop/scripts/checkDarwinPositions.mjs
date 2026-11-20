import koffi from 'koffi';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const pid = 23912;
const hProcess = openProcess(0x0410, false, pid);

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

const darwinBase = 0xb0d9ae30n;
const pBuf = readMemory(darwinBase, 0x200);

const POS_MAP = {
  0x1b0: 'STC', 0x1b1: 'AML', 0x1b2: 'AMR', 0x1b3: 'AMC',
  0x1b4: 'ML',  0x1b5: 'MR',  0x1b6: 'MC',  0x1b7: 'DM',
  0x1b8: 'WBL', 0x1b9: 'WBR', 0x1ba: 'DL',  0x1bb: 'DR',
  0x1bc: 'DC',  0x1bd: 'GK'
};

console.log('Checking position scores at +0x1B0 for Darwin Nunez:\n');
for (const [off, name] of Object.entries(POS_MAP)) {
  const score = pBuf.readUInt8(Number(off));
  if (score >= 10) {
    const fam = score >= 18 ? 'Natural' : (score >= 14 ? 'Accomplished' : 'Competent');
    console.log(`  ${name.padEnd(5)}: ${score} (${fam})`);
  }
}

closeHandle(hProcess);
