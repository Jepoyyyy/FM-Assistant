use std::ffi::c_void;

const PROCESS_VM_READ: u32 = 0x0010;
const PROCESS_VM_WRITE: u32 = 0x0020;
const PROCESS_VM_OPERATION: u32 = 0x0008;
const PROCESS_QUERY_INFORMATION: u32 = 0x0400;
const PAGE_EXECUTE_READWRITE: u32 = 0x40;
const MEM_COMMIT: u32 = 0x1000;
const MEM_RESERVE: u32 = 0x2000;
const PAGE_READWRITE: u32 = 0x04;
#[allow(dead_code)]
const PAGE_NOACCESS: u32 = 0x01;
#[allow(dead_code)]
const PAGE_GUARD: u32 = 0x100;

#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct MemoryBasicInformation {
    pub base_address: u64,
    pub allocation_base: u64,
    pub allocation_protect: u32,
    pub partition_id: u16,
    pub _pad1: u16,
    pub region_size: usize,
    pub state: u32,
    pub protect: u32,
    pub region_type: u32,
    pub _pad2: u32,
}

unsafe extern "system" {
    fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> *mut c_void;
    fn ReadProcessMemory(
        hProcess: *mut c_void,
        lpBaseAddress: *const c_void,
        lpBuffer: *mut c_void,
        nSize: usize,
        lpNumberOfBytesRead: *mut usize,
    ) -> i32;
    fn WriteProcessMemory(
        hProcess: *mut c_void,
        lpBaseAddress: *mut c_void,
        lpBuffer: *const c_void,
        nSize: usize,
        lpNumberOfBytesWritten: *mut usize,
    ) -> i32;
    fn VirtualProtectEx(
        hProcess: *mut c_void,
        lpAddress: *mut c_void,
        dwSize: usize,
        flNewProtect: u32,
        lpflOldProtect: *mut u32,
    ) -> i32;
    fn VirtualQueryEx(
        hProcess: *mut c_void,
        lpAddress: *const c_void,
        lpBuffer: *mut MemoryBasicInformation,
        dwLength: usize,
    ) -> usize;
    fn VirtualAllocEx(
        hProcess: *mut c_void,
        lpAddress: *mut c_void,
        dwSize: usize,
        flAllocationType: u32,
        flProtect: u32,
    ) -> *mut c_void;
    fn CloseHandle(hObject: *mut c_void) -> i32;
}

#[derive(Debug)]
pub struct ProcessHandle {
    pub pid: u32,
    pub handle: *mut c_void,
}

unsafe impl Send for ProcessHandle {}
unsafe impl Sync for ProcessHandle {}

impl Drop for ProcessHandle {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            unsafe { CloseHandle(self.handle); }
            self.handle = std::ptr::null_mut();
        }
    }
}

impl ProcessHandle {
    pub fn open_read(pid: u32) -> Option<Self> {
        let access = PROCESS_VM_READ | PROCESS_QUERY_INFORMATION;
        let handle = unsafe { OpenProcess(access, 0, pid) };
        if handle.is_null() {
            None
        } else {
            Some(Self { pid, handle })
        }
    }

    pub fn open_read_write(pid: u32) -> Option<Self> {
        let access = PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION;
        let handle = unsafe { OpenProcess(access, 0, pid) };
        if handle.is_null() {
            None
        } else {
            Some(Self { pid, handle })
        }
    }

    #[inline]
    pub fn read_bytes(&self, addr: u64, size: usize) -> Option<Vec<u8>> {
        if addr < 0x10000 || addr > 0x7FFFFFFFFFFF {
            return None;
        }
        let mut buf = vec![0u8; size];
        let mut bytes_read: usize = 0;
        let ok = unsafe {
            ReadProcessMemory(
                self.handle,
                addr as *const c_void,
                buf.as_mut_ptr() as *mut c_void,
                size,
                &mut bytes_read,
            )
        };
        if ok != 0 && bytes_read == size {
            Some(buf)
        } else {
            None
        }
    }

    #[inline]
    pub fn read_u16(&self, addr: u64) -> Option<u16> {
        let b = self.read_bytes(addr, 2)?;
        Some(u16::from_le_bytes([b[0], b[1]]))
    }

    #[inline]
    pub fn read_u32(&self, addr: u64) -> Option<u32> {
        let b = self.read_bytes(addr, 4)?;
        Some(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }

    #[inline]
    pub fn read_i32(&self, addr: u64) -> Option<i32> {
        let b = self.read_bytes(addr, 4)?;
        Some(i32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }

    pub fn query_memory_region(&self, addr: u64) -> Option<(u64, usize, u32, u32)> {
        let mut mbi = MemoryBasicInformation {
            base_address: 0,
            allocation_base: 0,
            allocation_protect: 0,
            partition_id: 0,
            _pad1: 0,
            region_size: 0,
            state: 0,
            protect: 0,
            region_type: 0,
            _pad2: 0,
        };
        let res = unsafe {
            VirtualQueryEx(
                self.handle,
                addr as *const c_void,
                &mut mbi,
                std::mem::size_of::<MemoryBasicInformation>(),
            )
        };
        if res == 0 {
            None
        } else {
            Some((mbi.base_address, mbi.region_size, mbi.state, mbi.protect))
        }
    }

    pub fn read_bytes_resilient(&self, addr: u64, size: usize) -> (Vec<u8>, Vec<bool>) {
        if size == 0 {
            return (Vec::new(), Vec::new());
        }
        if !(0x10000..=0x7FFFFFFFFFFF).contains(&addr) {
            return (vec![0u8; size], vec![false; size]);
        }
        if let Some(buf) = self.read_bytes(addr, size) {
            return (buf, vec![true; size]);
        }

        let mut buf = vec![0u8; size];
        let mut valid = vec![false; size];
        let mut off = 0usize;
        while off < size {
            let cur_addr = addr.saturating_add(off as u64);
            let page_rem = 0x1000usize - ((cur_addr & 0xFFF) as usize);
            let len = page_rem.min(size - off);
            let mut bytes_read: usize = 0;
            let ok = unsafe {
                ReadProcessMemory(
                    self.handle,
                    cur_addr as *const c_void,
                    buf[off..off + len].as_mut_ptr() as *mut c_void,
                    len,
                    &mut bytes_read,
                )
            };
            if ok != 0 && bytes_read == len {
                valid[off..off + len].fill(true);
            }
            off += len;
        }
        (buf, valid)
    }

    pub fn alloc_rw_page(&self, size: usize) -> Result<u64, String> {
        let aligned = (size.max(0x1000) + 0xFFF) & !0xFFF;
        let ptr = unsafe {
            VirtualAllocEx(
                self.handle,
                std::ptr::null_mut(),
                aligned,
                MEM_COMMIT | MEM_RESERVE,
                PAGE_READWRITE,
            )
        };
        if ptr.is_null() {
            return Err(
                "VirtualAllocEx failed to allocate memory in fm.exe (ensure Write permissions)"
                    .to_string(),
            );
        }
        let addr = ptr as u64;
        if !(0x10000..=0x7FFFFFFFFFFF).contains(&addr) {
            return Err("VirtualAllocEx returned an invalid address range".to_string());
        }
        Ok(addr)
    }

    #[inline]
    pub fn read_u64(&self, addr: u64) -> Option<u64> {
        let b = self.read_bytes(addr, 8)?;
        Some(u64::from_le_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]]))
    }

    pub fn read_fm_string(&self, ptr: u64) -> String {
        if ptr < 0x1000000 || ptr > 0x7FFFFFFFFFFF {
            return String::new();
        }
        let b = match self.read_bytes(ptr, 96) {
            Some(v) => v,
            None => return String::new(),
        };
        let len = u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize;
        if len == 0 || len > 80 || 4 + len > b.len() {
            return String::new();
        }
        String::from_utf8_lossy(&b[4..4 + len]).trim().to_string()
    }

    pub fn write_bytes_protected(&self, addr: u64, bytes: &[u8]) -> Result<usize, String> {
        if addr < 0x10000 || addr > 0x7FFFFFFFFFFF {
            return Err("Invalid memory address range".to_string());
        }
        let size = bytes.len();
        let mut old_protect: u32 = 0;

        let protect_ok = unsafe {
            VirtualProtectEx(
                self.handle,
                addr as *mut c_void,
                size,
                PAGE_EXECUTE_READWRITE,
                &mut old_protect,
            )
        };
        if protect_ok == 0 {
            return Err("VirtualProtectEx failed to grant PAGE_EXECUTE_READWRITE".to_string());
        }

        let mut bytes_written: usize = 0;
        let write_ok = unsafe {
            WriteProcessMemory(
                self.handle,
                addr as *mut c_void,
                bytes.as_ptr() as *const c_void,
                size,
                &mut bytes_written,
            )
        };

        // Always restore protection
        let mut dummy: u32 = 0;
        unsafe {
            VirtualProtectEx(
                self.handle,
                addr as *mut c_void,
                size,
                old_protect,
                &mut dummy,
            );
        }

        if write_ok == 0 || bytes_written != size {
            Err("WriteProcessMemory failed to write complete byte sequence".to_string())
        } else {
            Ok(bytes_written)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_memory_basic_information_size_is_48() {
        assert_eq!(std::mem::size_of::<MemoryBasicInformation>(), 48);
    }

    #[test]
    fn test_read_bytes_resilient_zero_size() {
        let handle = ProcessHandle {
            pid: 0,
            handle: std::ptr::null_mut(),
        };
        let (buf, valid) = handle.read_bytes_resilient(0, 0);
        assert!(buf.is_empty());
        assert!(valid.is_empty());
        std::mem::forget(handle);
    }
}
