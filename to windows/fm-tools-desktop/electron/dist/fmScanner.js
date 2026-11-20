import { createRequire } from "node:module";
var __require = /* @__PURE__ */ createRequire(import.meta.url);

// electron/memory/win32Bridge.ts
var PROCESS_VM_READ = 16;
var PROCESS_QUERY_INFORMATION = 1024;

class MockMemoryBridge {
  memoryMap = new Map;
  moduleBases = {};
  isOpen = false;
  currentPid = null;
  mockBuildId = 2081827;
  isAvailable() {
    return true;
  }
  setMockMemory(address, data) {
    this.memoryMap.set(address.toString(), Buffer.from(data));
  }
  setModuleBase(moduleName, base) {
    this.moduleBases[moduleName.toLowerCase()] = base;
  }
  setMockBuildId(buildId) {
    this.mockBuildId = buildId;
  }
  getMockBuildId() {
    return this.mockBuildId;
  }
  findProcess(processName) {
    if (processName.toLowerCase() === "fm.exe") {
      return 1337;
    }
    return null;
  }
  openProcess(pid) {
    this.currentPid = pid;
    this.isOpen = true;
    return true;
  }
  closeProcess() {
    this.isOpen = false;
    this.currentPid = null;
  }
  getModuleBase(moduleName) {
    return this.moduleBases[moduleName.toLowerCase()] ?? BigInt("0x7ff700000000");
  }
  readBuffer(address, size) {
    const key = address.toString();
    const exact = this.memoryMap.get(key);
    if (exact && exact.length >= size) {
      return exact.subarray(0, size);
    }
    for (const [addrStr, buf] of this.memoryMap.entries()) {
      const baseAddr = BigInt(addrStr);
      if (address >= baseAddr && address + BigInt(size) <= baseAddr + BigInt(buf.length)) {
        const offset = Number(address - baseAddr);
        return buf.subarray(offset, offset + size);
      }
    }
    return null;
  }
  readUInt64(address) {
    const buf = this.readBuffer(address, 8);
    if (!buf || buf.length < 8)
      return null;
    return buf.readBigUInt64LE(0);
  }
  readUInt32(address) {
    const buf = this.readBuffer(address, 4);
    if (!buf || buf.length < 4)
      return null;
    return buf.readUInt32LE(0);
  }
  readUInt16(address) {
    const buf = this.readBuffer(address, 2);
    if (!buf || buf.length < 2)
      return null;
    return buf.readUInt16LE(0);
  }
  readUInt8(address) {
    const buf = this.readBuffer(address, 1);
    if (!buf || buf.length < 1)
      return null;
    return buf.readUInt8(0);
  }
  readString(address, maxBytes = 256) {
    const buf = this.readBuffer(address, maxBytes);
    if (!buf)
      return null;
    const nullIdx = buf.indexOf(0);
    const slice = nullIdx !== -1 ? buf.subarray(0, nullIdx) : buf;
    return slice.toString("utf8");
  }
}
function createMockMemoryBridge() {
  return new MockMemoryBridge;
}

class Win32MemoryBridge {
  kernel32 = null;
  psapi = null;
  openProcessFn = null;
  closeHandleFn = null;
  readProcessMemoryFn = null;
  hProcess = null;
  constructor() {
    this.initKoffi();
  }
  initKoffi() {
    if (process.platform !== "win32")
      return;
    try {
      const koffi = __require("koffi");
      this.kernel32 = koffi.load("kernel32.dll");
      this.psapi = koffi.load("psapi.dll");
      this.openProcessFn = this.kernel32.func("OpenProcess", "intptr", ["uint32", "bool", "uint32"]);
      this.closeHandleFn = this.kernel32.func("CloseHandle", "bool", ["intptr"]);
      this.readProcessMemoryFn = this.kernel32.func("ReadProcessMemory", "bool", ["intptr", "intptr", "_Out_ uint8_t *", "size_t", "_Out_ size_t *"]);
    } catch (err) {
      console.warn("Failed to initialize Win32 FFI bindings via koffi:", err);
    }
  }
  isAvailable() {
    return process.platform === "win32" && this.readProcessMemoryFn !== null;
  }
  findProcess(processName) {
    try {
      const { execSync } = __require("child_process");
      const stdout = execSync(`tasklist /FI "IMAGENAME eq ${processName}" /FO CSV /NH`, { encoding: "utf8" });
      const line = stdout.split(`
`)[0];
      if (line && line.includes(processName)) {
        const parts = line.split(",");
        if (parts.length >= 2) {
          const pid = parseInt(parts[1].replace(/"/g, "").trim(), 10);
          if (!isNaN(pid))
            return pid;
        }
      }
    } catch {}
    return null;
  }
  openProcess(pid) {
    if (!this.openProcessFn)
      return false;
    this.closeProcess();
    const handle = this.openProcessFn(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, false, pid);
    if (!handle || handle === 0)
      return false;
    this.hProcess = handle;
    return true;
  }
  closeProcess() {
    if (this.hProcess && this.closeHandleFn) {
      this.closeHandleFn(this.hProcess);
      this.hProcess = null;
    }
  }
  getModuleBase(moduleName) {
    if (!this.hProcess || !this.psapi)
      return null;
    try {
      const koffi = __require("koffi");
      const enumProcessModulesEx = this.psapi.func("EnumProcessModulesEx", "bool", ["intptr", "_Out_ intptr *", "uint32", "_Out_ uint32 *", "uint32"]);
      const hMods = [0];
      const cbNeeded = [0];
      const result = enumProcessModulesEx(this.hProcess, hMods, koffi.sizeof("intptr"), cbNeeded, 3);
      if (Boolean(result) && hMods[0]) {
        return BigInt(hMods[0]);
      }
    } catch (err) {
      console.warn("EnumProcessModulesEx failed:", err);
    }
    return null;
  }
  readBuffer(address, size) {
    if (!this.hProcess || !this.readProcessMemoryFn)
      return null;
    const outBuf = Buffer.alloc(size);
    const bytesRead = [0];
    const success = Boolean(this.readProcessMemoryFn(this.hProcess, address, outBuf, size, bytesRead));
    if (success && bytesRead[0] > 0) {
      return outBuf.subarray(0, bytesRead[0]);
    }
    return null;
  }
  readUInt64(address) {
    const buf = this.readBuffer(address, 8);
    if (!buf || buf.length < 8)
      return null;
    return buf.readBigUInt64LE(0);
  }
  readUInt32(address) {
    const buf = this.readBuffer(address, 4);
    if (!buf || buf.length < 4)
      return null;
    return buf.readUInt32LE(0);
  }
  readUInt16(address) {
    const buf = this.readBuffer(address, 2);
    if (!buf || buf.length < 2)
      return null;
    return buf.readUInt16LE(0);
  }
  readUInt8(address) {
    const buf = this.readBuffer(address, 1);
    if (!buf || buf.length < 1)
      return null;
    return buf.readUInt8(0);
  }
  readString(address, maxBytes = 256) {
    const buf = this.readBuffer(address, maxBytes);
    if (!buf)
      return null;
    const nullIdx = buf.indexOf(0);
    const slice = nullIdx !== -1 ? buf.subarray(0, nullIdx) : buf;
    return slice.toString("utf8");
  }
}
var activeBridge = null;
function getMemoryBridge() {
  if (!activeBridge) {
    if (process.platform === "win32") {
      const win32 = new Win32MemoryBridge;
      if (win32.isAvailable()) {
        activeBridge = win32;
        return activeBridge;
      }
    }
    activeBridge = new MockMemoryBridge;
  }
  return activeBridge;
}

// electron/memory/fmScanner.ts
var KNOWN_FM24_BUILDS = {
  2081827: {
    version: "24.4.2",
    globalTableRva: BigInt("0x642ec80"),
    vtablePlayerLow16: 61048,
    vtablePlayerStaffLow16: 60600,
    vtableStaffLow16: 50008,
    vtableOfficialLow16: 41864,
    playerDataSubOffset: BigInt(632),
    playerStaffSubOffset: BigInt(872),
    playingDataOffset: 520
  },
  2064704: {
    version: "24.4.1",
    globalTableRva: BigInt("0x642ec80"),
    vtablePlayerLow16: 61048,
    vtablePlayerStaffLow16: 60600,
    vtableStaffLow16: 50008,
    vtableOfficialLow16: 41864,
    playerDataSubOffset: BigInt(632),
    playerStaffSubOffset: BigInt(872),
    playingDataOffset: 520
  },
  2064705: {
    version: "24.4.1",
    globalTableRva: BigInt("0x6458720"),
    vtablePlayerLow16: 16856,
    vtablePlayerStaffLow16: 17848,
    vtableStaffLow16: 5816,
    vtableOfficialLow16: 63224,
    playerDataSubOffset: BigInt(632),
    playerStaffSubOffset: BigInt(872),
    playingDataOffset: 520
  },
  2064706: {
    version: "24.4.1",
    globalTableRva: BigInt("0x63c8a60"),
    vtablePlayerLow16: 34680,
    vtablePlayerStaffLow16: 33080,
    vtableStaffLow16: 23640,
    vtableOfficialLow16: 0,
    playerDataSubOffset: BigInt(464),
    playerStaffSubOffset: BigInt(704),
    playingDataOffset: 352
  },
  1967899: {
    version: "24.3.0",
    globalTableRva: BigInt("0x642ec80"),
    vtablePlayerLow16: 61048,
    vtablePlayerStaffLow16: 60568,
    vtableStaffLow16: 50008,
    vtableOfficialLow16: 41832,
    playerDataSubOffset: BigInt(632),
    playerStaffSubOffset: BigInt(872),
    playingDataOffset: 520
  },
  1967900: {
    version: "24.3.0",
    globalTableRva: BigInt("0x6458720"),
    vtablePlayerLow16: 16856,
    vtablePlayerStaffLow16: 17816,
    vtableStaffLow16: 5816,
    vtableOfficialLow16: 63192,
    playerDataSubOffset: BigInt(632),
    playerStaffSubOffset: BigInt(872),
    playingDataOffset: 520
  },
  1967901: {
    version: "24.3.0",
    globalTableRva: BigInt("0x63c7a60"),
    vtablePlayerLow16: 30584,
    vtablePlayerStaffLow16: 28952,
    vtableStaffLow16: 19544,
    vtableOfficialLow16: 0,
    playerDataSubOffset: BigInt(464),
    playerStaffSubOffset: BigInt(704),
    playingDataOffset: 352
  },
  1956370: {
    version: "24.2.0",
    globalTableRva: BigInt("0x642cc70"),
    vtablePlayerLow16: 52776,
    vtablePlayerStaffLow16: 52232,
    vtableStaffLow16: 41736,
    vtableOfficialLow16: 33560,
    playerDataSubOffset: BigInt(632),
    playerStaffSubOffset: BigInt(872),
    playingDataOffset: 520
  },
  1956371: {
    version: "24.2.0",
    globalTableRva: BigInt("0x6455710"),
    vtablePlayerLow16: 4488,
    vtablePlayerStaffLow16: 5384,
    vtableStaffLow16: 58984,
    vtableOfficialLow16: 50824,
    playerDataSubOffset: BigInt(632),
    playerStaffSubOffset: BigInt(872),
    playingDataOffset: 520
  },
  1956372: {
    version: "24.2.0",
    globalTableRva: BigInt("0x63c5a50"),
    vtablePlayerLow16: 22312,
    vtablePlayerStaffLow16: 20616,
    vtableStaffLow16: 11272,
    vtableOfficialLow16: 0,
    playerDataSubOffset: BigInt(464),
    playerStaffSubOffset: BigInt(704),
    playingDataOffset: 352
  }
};
function resolveGlobalVector(bridge, tableBase, offset) {
  const ptr1 = bridge.readUInt64(tableBase + offset);
  if (!ptr1 || ptr1 < BigInt("0x10000") || ptr1 > BigInt("0x7fffffffffff")) {
    return null;
  }
  const vecAddr = bridge.readUInt64(ptr1 + BigInt(128));
  if (!vecAddr || vecAddr < BigInt("0x10000") || vecAddr > BigInt("0x7fffffffffff")) {
    return null;
  }
  const vStart = bridge.readUInt64(vecAddr);
  const vEnd = bridge.readUInt64(vecAddr + BigInt(8));
  if (!vStart || !vEnd || vEnd < vStart || (vEnd - vStart) % BigInt(8) !== BigInt(0)) {
    return null;
  }
  const count = Number((vEnd - vStart) / BigInt(8));
  return { vecAddr, vStart, vEnd, count };
}
function formatFmDateHelper(dayOfYear, year) {
  if (!dayOfYear || dayOfYear <= 0 || dayOfYear > 366 || !year || year < 1900 || year > 2100)
    return null;
  const isLeap = year % 4 === 0 && year % 100 !== 0 || year % 400 === 0;
  const monthDays = isLeap ? [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let rem = dayOfYear;
  let month = 1;
  for (const md of monthDays) {
    if (rem <= md)
      break;
    rem -= md;
    month++;
  }
  return {
    dateStr: `${year}-${String(Math.min(12, month)).padStart(2, "0")}-${String(Math.max(1, rem)).padStart(2, "0")}`,
    month,
    day: rem
  };
}
function detectInGameDateAndSeason(bridge, baseAddress) {
  const probeBases = [
    BigInt("0x53790000"),
    BigInt("0xc7610000"),
    BigInt("0x72b90000"),
    BigInt("0x7ccbe000"),
    BigInt("0x3d880000")
  ];
  const monthMap = {
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12
  };
  for (const pBase of probeBases) {
    const buf = bridge.readBuffer(pBase, 128 * 1024);
    if (!buf)
      continue;
    const text = buf.toString("latin1");
    const m = text.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(202\d)\b/i);
    if (m && !m[0].includes("23 Oct 2023") && !m[0].includes("Nov 2026")) {
      const day = parseInt(m[1], 10);
      const mStr = m[2].toLowerCase().slice(0, 3);
      const month = monthMap[mStr] || 8;
      const year = parseInt(m[3], 10);
      const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const season = month >= 7 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
      return { date: dateStr, season, year, dayOfYear: day };
    }
    for (let i = 0;i <= buf.length - 4; i += 2) {
      const yr = buf.readUInt16LE(i + 2);
      if (yr >= 2024 && yr <= 2035) {
        const day = buf.readUInt16LE(i);
        if (day >= 1 && day <= 366) {
          const formatted = formatFmDateHelper(day, yr);
          if (formatted) {
            const season = formatted.month >= 7 ? `${yr}/${yr + 1}` : `${yr - 1}/${yr}`;
            return { date: formatted.dateStr, season, year: yr, dayOfYear: day };
          }
        }
      }
    }
  }
  return null;
}
function detectFmProcess(bridge) {
  if (bridge instanceof MockMemoryBridge) {
    const buildId = bridge.getMockBuildId();
    const buildSpec = KNOWN_FM24_BUILDS[buildId];
    return {
      running: true,
      pid: 1337,
      buildId,
      version: buildSpec?.version ?? "24.4.2"
    };
  }
  const pid = bridge.findProcess("fm.exe");
  if (!pid) {
    return { running: false };
  }
  const opened = bridge.openProcess(pid);
  if (!opened) {
    return { running: false, pid };
  }
  const base = bridge.getModuleBase("fm.exe");
  if (!base) {
    bridge.closeProcess();
    return { running: true, pid };
  }
  for (const [buildIdStr, spec] of Object.entries(KNOWN_FM24_BUILDS)) {
    const buildId = Number(buildIdStr);
    const tableBase = base + spec.globalTableRva;
    const cont = resolveGlobalVector(bridge, tableBase, BigInt(-192 + 304));
    const inj = resolveGlobalVector(bridge, tableBase, BigInt(-192 + 392));
    if (cont?.count === 7 && inj?.count === 28) {
      const dateInfo = detectInGameDateAndSeason(bridge, base);
      return {
        running: true,
        pid,
        buildId,
        version: spec.version,
        inGameDate: dateInfo?.date,
        inGameSeason: dateInfo?.season,
        inGameYear: dateInfo?.year
      };
    }
  }
  for (const [buildIdStr, spec] of Object.entries(KNOWN_FM24_BUILDS)) {
    const buildId = Number(buildIdStr);
    const tablePtrAddress = base + spec.globalTableRva;
    const tableStructPtr = bridge.readUInt64(tablePtrAddress);
    if (tableStructPtr && tableStructPtr > BigInt("0x10000")) {
      return {
        running: true,
        pid,
        buildId,
        version: spec.version
      };
    }
  }
  return { running: true, pid, version: "Unknown FM24" };
}
function resolveFmOffsets(bridge) {
  const status = detectFmProcess(bridge);
  if (!status.running || !status.buildId) {
    return null;
  }
  const spec = KNOWN_FM24_BUILDS[status.buildId];
  if (!spec) {
    return null;
  }
  const baseAddress = bridge.getModuleBase("fm.exe");
  if (!baseAddress) {
    return null;
  }
  if (bridge instanceof MockMemoryBridge) {
    const globalTableAddress = baseAddress + spec.globalTableRva;
    const tableStructAddress = bridge.readUInt64(globalTableAddress);
    if (!tableStructAddress || tableStructAddress === BigInt(0)) {
      return null;
    }
    return {
      buildId: status.buildId,
      baseAddress,
      peopleOffset: bridge.readUInt64(tableStructAddress + BigInt(80)) ?? BigInt(0),
      teamOffset: bridge.readUInt64(tableStructAddress + BigInt(104)) ?? BigInt(0),
      clubOffset: bridge.readUInt64(tableStructAddress + BigInt(144)) ?? BigInt(0),
      stadiumOffset: bridge.readUInt64(tableStructAddress + BigInt(160)) ?? BigInt(0),
      nationOffset: bridge.readUInt64(tableStructAddress + BigInt(88)) ?? BigInt(0),
      agreementOffset: bridge.readUInt64(tableStructAddress + BigInt(96)) ?? BigInt(0)
    };
  }
  const tableBase = baseAddress + spec.globalTableRva;
  const rbx = BigInt(-192);
  const citiesVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(280));
  const clubsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(296));
  const continentsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(304));
  const nationsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(312));
  const competitionsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(320));
  const peopleVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(376));
  const injuriesVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(392));
  const stadiumsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(400));
  const teamsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(424));
  const agreementsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(456));
  const dateInfo = detectInGameDateAndSeason(bridge, baseAddress);
  return {
    buildId: status.buildId,
    baseAddress,
    globalTableAddress: tableBase,
    inGameDate: dateInfo?.date,
    inGameSeason: dateInfo?.season,
    inGameYear: dateInfo?.year,
    peopleOffset: peopleVec?.vecAddr ?? tableBase + BigInt(184),
    peopleVectorStart: peopleVec?.vStart ?? BigInt(0),
    peopleCount: peopleVec?.count ?? 0,
    teamOffset: teamsVec?.vecAddr ?? tableBase + BigInt(232),
    clubOffset: clubsVec?.vecAddr ?? tableBase + BigInt(104),
    stadiumOffset: stadiumsVec?.vecAddr ?? tableBase + BigInt(208),
    nationOffset: nationsVec?.vecAddr ?? tableBase + BigInt(120),
    agreementOffset: agreementsVec?.vecAddr ?? tableBase + BigInt(264),
    competitionOffset: competitionsVec?.vecAddr ?? tableBase + BigInt(128),
    continentOffset: continentsVec?.vecAddr ?? tableBase + BigInt(112),
    cityOffset: citiesVec?.vecAddr ?? tableBase + BigInt(88),
    injuryOffset: injuriesVec?.vecAddr ?? tableBase + BigInt(200),
    tacticVectorOffset: tableBase - BigInt(112)
  };
}
export {
  KNOWN_FM24_BUILDS,
  detectFmProcess,
  detectInGameDateAndSeason,
  formatFmDateHelper,
  resolveFmOffsets,
  resolveGlobalVector
};
