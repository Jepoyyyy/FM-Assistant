import koffi from 'koffi';

const user32 = koffi.load('user32.dll');
const enumWindows = user32.func('EnumWindows', 'bool', ['intptr', 'intptr']);
const getWindowThreadProcessId = user32.func('GetWindowThreadProcessId', 'uint32', ['intptr', '_Out_ uint32_t *']);
const getWindowTextW = user32.func('GetWindowTextW', 'int', ['intptr', '_Out_ uint16_t *', 'int']);
const isWindowVisible = user32.func('IsWindowVisible', 'bool', ['intptr']);

const targetPid = 23912;

console.log('Enumerating windows for PID ' + targetPid + '...');

const EnumWindowsCallback = koffi.proto('bool EnumWindowsCallback(intptr hwnd, intptr lParam)');

const enumCallback = koffi.register((hwnd, lParam) => {
  const pidArr = [0];
  getWindowThreadProcessId(hwnd, pidArr);
  if (pidArr[0] === targetPid) {
    const titleBuf = new Uint16Array(512);
    const len = getWindowTextW(hwnd, titleBuf, 512);
    if (len > 0) {
      const title = Buffer.from(titleBuf.buffer, 0, len * 2).toString('utf16le');
      console.log('  HWND: 0x' + hwnd.toString(16) + ' | Visible: ' + isWindowVisible(hwnd) + ' | Title: "' + title + '"');
    }
  }
  return true;
}, koffi.pointer(EnumWindowsCallback));

enumWindows(enumCallback, 0);
