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
export {
  MockMemoryBridge,
  Win32MemoryBridge,
  createMockMemoryBridge,
  getMemoryBridge
};
