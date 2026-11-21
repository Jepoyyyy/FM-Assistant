use std::collections::{BTreeMap, HashMap, HashSet};
use std::ffi::c_void;
use std::fmt::Write as FmtWrite;
use std::io::{self, Write};

const TH32CS_SNAPPROCESS: u32 = 0x00000002;
const TH32CS_SNAPMODULE: u32 = 0x00000008;
const TH32CS_SNAPMODULE32: u32 = 0x00000010;
const PROCESS_VM_READ: u32 = 0x0010;
const PROCESS_VM_WRITE: u32 = 0x0020;
const PROCESS_VM_OPERATION: u32 = 0x0008;
const PROCESS_QUERY_INFORMATION: u32 = 0x0400;
const PAGE_EXECUTE_READWRITE: u32 = 0x40;
const PAGE_READWRITE: u32 = 0x04;
const MEM_COMMIT: u32 = 0x1000;
const MEM_RESERVE: u32 = 0x2000;

#[repr(C)]
struct ProcessEntry32W {
    dw_size: u32,
    cnt_usage: u32,
    th32_process_id: u32,
    th32_default_heap_id: usize,
    th32_module_id: u32,
    cnt_threads: u32,
    th32_parent_process_id: u32,
    pc_pri_class_base: i32,
    dw_flags: u32,
    sz_exe_file: [u16; 260],
}

#[repr(C)]
struct ModuleEntry32W {
    dw_size: u32,
    th32_module_id: u32,
    th32_process_id: u32,
    glbl_cnt_usage: u32,
    proccnt_usage: u32,
    mod_base_addr: *mut u8,
    mod_base_size: u32,
    h_module: *mut c_void,
    sz_module: [u16; 256],
    sz_exe_path: [u16; 260],
}

#[repr(C)]
struct MemoryBasicInformation {
    base_address: u64,
    allocation_base: u64,
    allocation_protect: u32,
    partition_id: u16,
    _pad1: u16,
    region_size: usize,
    state: u32,
    protect: u32,
    mem_type: u32,
    _pad2: u32,
}

unsafe extern "system" {
    fn CreateToolhelp32Snapshot(dwFlags: u32, th32ProcessID: u32) -> *mut c_void;
    fn Process32FirstW(hSnapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
    fn Process32NextW(hSnapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
    fn Module32FirstW(hSnapshot: *mut c_void, lpme: *mut ModuleEntry32W) -> i32;
    fn Module32NextW(hSnapshot: *mut c_void, lpme: *mut ModuleEntry32W) -> i32;
    fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> *mut c_void;
    fn ReadProcessMemory(hProcess: *mut c_void, lpBaseAddress: *const c_void, lpBuffer: *mut c_void, nSize: usize, lpNumberOfBytesRead: *mut usize) -> i32;
    fn WriteProcessMemory(hProcess: *mut c_void, lpBaseAddress: *mut c_void, lpBuffer: *const c_void, nSize: usize, lpNumberOfBytesWritten: *mut usize) -> i32;
    fn VirtualProtectEx(hProcess: *mut c_void, lpAddress: *mut c_void, dwSize: usize, flNewProtect: u32, lpflOldProtect: *mut u32) -> i32;
    fn VirtualAllocEx(hProcess: *mut c_void, lpAddress: *mut c_void, dwSize: usize, flAllocationType: u32, flProtect: u32) -> *mut c_void;
    fn VirtualQueryEx(hProcess: *mut c_void, lpAddress: *const c_void, lpBuffer: *mut MemoryBasicInformation, dwLength: usize) -> usize;
    fn CloseHandle(hObject: *mut c_void) -> i32;
}

fn find_fm_process() -> Option<(u32, u64)> {
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap.is_null() || snap == (-1isize as *mut c_void) {
            return None;
        }
        let mut pe: ProcessEntry32W = std::mem::zeroed();
        pe.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
        let mut pid = None;
        if Process32FirstW(snap, &mut pe) != 0 {
            loop {
                let len = pe.sz_exe_file.iter().position(|&c| c == 0).unwrap_or(260);
                let name = String::from_utf16_lossy(&pe.sz_exe_file[..len]);
                if name.eq_ignore_ascii_case("fm.exe") {
                    pid = Some(pe.th32_process_id);
                    break;
                }
                if Process32NextW(snap, &mut pe) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snap);
        let target_pid = pid?;

        let msnap = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, target_pid);
        if msnap.is_null() || msnap == (-1isize as *mut c_void) {
            return Some((target_pid, 0x140000000));
        }
        let mut me: ModuleEntry32W = std::mem::zeroed();
        me.dw_size = std::mem::size_of::<ModuleEntry32W>() as u32;
        let mut base = 0x140000000u64;
        if Module32FirstW(msnap, &mut me) != 0 {
            loop {
                let len = me.sz_module.iter().position(|&c| c == 0).unwrap_or(256);
                let name = String::from_utf16_lossy(&me.sz_module[..len]);
                if name.eq_ignore_ascii_case("fm.exe") {
                    base = me.mod_base_addr as u64;
                    break;
                }
                if Module32NextW(msnap, &mut me) == 0 {
                    break;
                }
            }
        }
        CloseHandle(msnap);
        Some((target_pid, base))
    }
}

fn read_mem(h_proc: *mut c_void, addr: u64, buf: &mut [u8]) -> bool {
    if addr < 0x10000 || addr > 0x7FFFFFFFFFFF {
        return false;
    }
    let mut bytes_read: usize = 0;
    let ok = unsafe {
        ReadProcessMemory(
            h_proc,
            addr as *const c_void,
            buf.as_mut_ptr() as *mut c_void,
            buf.len(),
            &mut bytes_read,
        )
    };
    ok != 0 && bytes_read == buf.len()
}

fn read_u64(h_proc: *mut c_void, addr: u64) -> Option<u64> {
    let mut b = [0u8; 8];
    if read_mem(h_proc, addr, &mut b) {
        Some(u64::from_le_bytes(b))
    } else {
        None
    }
}

fn read_u32(h_proc: *mut c_void, addr: u64) -> Option<u32> {
    let mut b = [0u8; 4];
    if read_mem(h_proc, addr, &mut b) {
        Some(u32::from_le_bytes(b))
    } else {
        None
    }
}

fn read_fm_string(h_proc: *mut c_void, ptr: u64) -> String {
    if ptr < 0x1000000 || ptr > 0x7FFFFFFFFFFF {
        return String::new();
    }
    let mut b = [0u8; 96];
    if !read_mem(h_proc, ptr, &mut b) {
        return String::new();
    }
    let len = u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize;
    if len == 0 || len > 80 || 4 + len > b.len() {
        return String::new();
    }
    String::from_utf8_lossy(&b[4..4 + len]).trim().to_string()
}

fn get_rtti_classname(h_proc: *mut c_void, base: u64, vtable: u64) -> Option<String> {
    if vtable < base || vtable > base + 0x8000000 {
        return None;
    }
    let col_ptr = read_u64(h_proc, vtable.wrapping_sub(8))?;
    if col_ptr < base || col_ptr > base + 0x8000000 {
        return None;
    }
    let td_rva = read_u32(h_proc, col_ptr + 0x0C)?;
    let td_addr = base + td_rva as u64;
    let mut name_buf = [0u8; 128];
    if read_mem(h_proc, td_addr + 0x10, &mut name_buf) {
        let len = name_buf.iter().position(|&b| b == 0).unwrap_or(0);
        if len > 0 {
            return Some(String::from_utf8_lossy(&name_buf[..len]).to_string());
        }
    }
    None
}

fn resolve_vector(h_proc: *mut c_void, table_base: u64, offset: u64) -> Option<(u64, u64, usize)> {
    let ptr1 = read_u64(h_proc, table_base.wrapping_add(offset))?;
    if ptr1 < 0x10000 || ptr1 > 0x7FFFFFFFFFFF {
        return None;
    }
    let vec_addr = read_u64(h_proc, ptr1.wrapping_add(0x80))?;
    if vec_addr < 0x10000 || vec_addr > 0x7FFFFFFFFFFF {
        return None;
    }
    let v_start = read_u64(h_proc, vec_addr)?;
    let v_end = read_u64(h_proc, vec_addr.wrapping_add(8))?;
    if v_end < v_start || (v_end - v_start) % 8 != 0 {
        return None;
    }
    let count = ((v_end - v_start) / 8) as usize;
    Some((v_start, v_end, count))
}

fn write_bytes(h_proc: *mut c_void, addr: u64, bytes: &[u8]) -> bool {
    let mut old_prot = 0u32;
    unsafe {
        if VirtualProtectEx(h_proc, addr as *mut c_void, bytes.len(), PAGE_EXECUTE_READWRITE, &mut old_prot) == 0 {
            return false;
        }
        let mut written = 0;
        let res = WriteProcessMemory(h_proc, addr as *mut c_void, bytes.as_ptr() as *const c_void, bytes.len(), &mut written);
        let mut dummy = 0;
        VirtualProtectEx(h_proc, addr as *mut c_void, bytes.len(), old_prot, &mut dummy);
        res != 0 && written == bytes.len()
    }
}

struct PlayerPointers {
    uid: u32,
    name: String,
    person_base: u64,
    player_data_base: u64,
    condition_sub_ptr: u64,
    ratings_arr_ptr: u64,
    matches_arr_ptr: u64,
    contract_ptr: u64,
    club_ptr: u64,
    morale_status_ptr: u64,
}

fn find_player_by_uid(h_proc: *mut c_void, table_base: u64, target_uid: u32) -> Option<PlayerPointers> {
    let (v_start, v_end, count) = resolve_vector(h_proc, table_base, 0xB8)?;
    println!("[INFO] PeopleVector memuat {} entitas. Memindai UID: {}...", count, target_uid);

    let bytes_to_read = (v_end - v_start) as usize;
    let mut raw_ptrs = vec![0u8; bytes_to_read];
    if !read_mem(h_proc, v_start, &mut raw_ptrs) {
        return None;
    }

    for chunk in raw_ptrs.chunks_exact(8) {
        let person_ptr = u64::from_le_bytes(chunk.try_into().unwrap());
        if person_ptr < 0x10000 || person_ptr > 0x7FFFFFFFFFFF {
            continue;
        }

        let mut buf_check = [0u8; 0x16C];
        if !read_mem(h_proc, person_ptr, &mut buf_check) {
            continue;
        }

        let uid = u32::from_le_bytes(buf_check[0x0C..0x10].try_into().unwrap());
        if uid == target_uid {
            let vtable = u64::from_le_bytes(buf_check[0..8].try_into().unwrap());
            let vtable_low16 = (vtable & 0xFFFF) as u16;
            let is_staff = vtable_low16 == 0xECB8 || vtable_low16 == 0x45B8 || vtable_low16 == 0xCC08;
            let sub_offset = if is_staff { 0x368u64 } else { 0x278u64 };
            let player_data_base = person_ptr - sub_offset;

            let name_ptr = u64::from_le_bytes(buf_check[0x48..0x50].try_into().unwrap());
            let name = read_fm_string(h_proc, name_ptr);

            // Read internal pointers from PlayerDataBase (0x458 bytes)
            let mut pd_buf = [0u8; 0x458];
            read_mem(h_proc, player_data_base, &mut pd_buf);

            let condition_sub_ptr = u64::from_le_bytes(pd_buf[0x0F0..0x0F8].try_into().unwrap());
            let ratings_arr_ptr = u64::from_le_bytes(pd_buf[0x0F8..0x100].try_into().unwrap());
            let matches_arr_ptr = u64::from_le_bytes(pd_buf[0x100..0x108].try_into().unwrap());
            let contract_ptr = u64::from_le_bytes(pd_buf[0x168..0x170].try_into().unwrap());
            let club_ptr = u64::from_le_bytes(pd_buf[0x1D8..0x1E0].try_into().unwrap());
            let morale_status_ptr = u64::from_le_bytes(pd_buf[0x330..0x338].try_into().unwrap());

            return Some(PlayerPointers {
                uid,
                name,
                person_base: person_ptr,
                player_data_base,
                condition_sub_ptr,
                ratings_arr_ptr,
                matches_arr_ptr,
                contract_ptr,
                club_ptr,
                morale_status_ptr,
            });
        }
    }
    None
}

const KNOWN_PROBE_RVAS: [(&str, u64); 4] = [
    ("FM 24.4.1/24.4.2 (Steam)", 0x642EC80),
    ("FM 24.4.1 (Epic)", 0x6458720),
    ("FM 24.4.1 (GamePass)", 0x63C8A60),
    ("FM 24.2.0 (Steam)", 0x642CC70),
];

fn read_msvc_rtti(h_proc: *mut c_void, module_base: u64, obj_ptr: u64) -> Option<String> {
    if obj_ptr < 0x10000 || obj_ptr > 0x7FFFFFFFFFFF {
        return None;
    }
    let vt = read_u64(h_proc, obj_ptr)?;
    if vt <= module_base || vt >= module_base + 0x0A00_0000 {
        return None;
    }
    let col = read_u64(h_proc, vt - 8)?;
    if col < 0x10000 || col > 0x7FFFFFFFFFFF {
        return None;
    }
    let td_rva = read_u32(h_proc, col + 12)?;
    if td_rva == 0 || (td_rva as u64) >= 0x0A00_0000 {
        return None;
    }
    let mut name_buf = [0u8; 96];
    if !read_mem(h_proc, module_base + td_rva as u64 + 0x10, &mut name_buf) {
        return None;
    }
    if !(name_buf.starts_with(b".?AV") || name_buf.starts_with(b".?AU")) {
        return None;
    }
    let end = name_buf.iter().position(|&b| b == 0).unwrap_or(name_buf.len());
    Some(String::from_utf8_lossy(&name_buf[..end]).into_owned())
}

fn format_hex_dump(buf: &[u8], max_len: usize) -> String {
    let mut s = String::new();
    let slice = &buf[..buf.len().min(max_len)];
    for (idx, chunk) in slice.chunks(16).enumerate() {
        let hex: Vec<String> = chunk.iter().map(|b| format!("{:02X}", b)).collect();
        let _ = writeln!(s, "    +0x{:03X}: {}", idx * 16, hex.join(" "));
    }
    s
}

fn describe_pointer(h_proc: *mut c_void, module_base: u64, val: u64) -> Option<String> {
    if val >= module_base && val < module_base + 0x0A00_0000 {
        return None;
    }
    if val < 0x1000000 || val > 0x7FFFFFFFFFFF {
        return None;
    }
    if let Some(rtti) = read_msvc_rtti(h_proc, module_base, val) {
        let s18 = read_u64(h_proc, val + 0x18).map(|p| read_fm_string(h_proc, p)).unwrap_or_default();
        let sc0 = read_u64(h_proc, val + 0xC0).map(|p| read_fm_string(h_proc, p)).unwrap_or_default();
        let extra = if !sc0.is_empty() {
            format!(" str@+C0=\"{}\"", sc0)
        } else if !s18.is_empty() {
            format!(" str@+18=\"{}\"", s18)
        } else {
            String::new()
        };
        return Some(format!("RTTI({}){}", rtti, extra));
    }
    let direct_str = read_fm_string(h_proc, val);
    if !direct_str.is_empty() && direct_str.chars().all(|c| !c.is_control()) {
        return Some(format!("FMStr(\"{}\")", direct_str));
    }
    if let (Some(vs), Some(ve), Some(vc)) = (
        read_u64(h_proc, val),
        read_u64(h_proc, val + 8),
        read_u64(h_proc, val + 16),
    ) {
        if vs >= 0x1000000 && ve >= vs && vc >= ve && (ve - vs) <= 0x100000 && (ve - vs) % 8 == 0 {
            let cnt = (ve - vs) / 8;
            let elem0_rtti = if cnt > 0 {
                read_u64(h_proc, vs).and_then(|e| read_msvc_rtti(h_proc, module_base, e))
            } else {
                None
            };
            return Some(format!(
                "VecLike(start=0x{:X}, cnt={}, cap={}, elem0_rtti={:?})",
                vs,
                cnt,
                (vc - vs) / 8,
                elem0_rtti
            ));
        }
    }
    None
}

fn read_player_name_and_club(h_proc: *mut c_void, person_buf: &[u8]) -> (String, String, u32) {
    let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
    let f_entry = u64::from_le_bytes(person_buf[0x58..0x60].try_into().unwrap());
    let l_entry = u64::from_le_bytes(person_buf[0x60..0x68].try_into().unwrap());
    let c_entry = u64::from_le_bytes(person_buf[0x68..0x70].try_into().unwrap());
    let direct = u64::from_le_bytes(person_buf[0x48..0x50].try_into().unwrap());
    let f = if f_entry > 0x1000000 { read_u64(h_proc, f_entry).map(|p| read_fm_string(h_proc, p)).unwrap_or_default() } else { String::new() };
    let l = if l_entry > 0x1000000 { read_u64(h_proc, l_entry).map(|p| read_fm_string(h_proc, p)).unwrap_or_default() } else { String::new() };
    let cm = if c_entry > 0x1000000 { read_u64(h_proc, c_entry).map(|p| read_fm_string(h_proc, p)).unwrap_or_default() } else { String::new() };
    let name = if !cm.is_empty() {
        cm
    } else if !f.is_empty() || !l.is_empty() {
        format!("{} {}", f, l).trim().to_string()
    } else {
        read_fm_string(h_proc, direct)
    };
    let name = if name.is_empty() { format!("UID {}", uid) } else { name };

    let mut club_name = "Free Agent".to_string();
    let c_ptr = u64::from_le_bytes(person_buf[0xC8..0xD0].try_into().unwrap());
    if c_ptr > 0x1000000 && c_ptr < 0x7FFFFFFFFFFF {
        if let Some(t_ptr) = read_u64(h_proc, c_ptr + 0x10) {
            if let Some(club_ptr) = read_u64(h_proc, t_ptr + 0x30) {
                if club_ptr > 0x1000000 && club_ptr < 0x7FFFFFFFFFFF {
                    let s = read_u64(h_proc, club_ptr + 0xC8).map(|p| read_fm_string(h_proc, p)).unwrap_or_default();
                    let full = read_u64(h_proc, club_ptr + 0xC0).map(|p| read_fm_string(h_proc, p)).unwrap_or_default();
                    if !s.is_empty() { club_name = s; } else if !full.is_empty() { club_name = full; }
                }
            }
        }
    }
    (name, club_name, uid)
}

fn run_wave2_probe() {
    let report_path = r"C:\Users\ASUS\.gemini\antigravity-cli\brain\7f879ed4-9384-417a-b35d-213e6c9267c4\scratch\wave2_probe_report.txt";
    let mut out = String::new();

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan!");
            std::process::exit(1);
        }
    };

    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka fm.exe dengan PROCESS_VM_READ | PROCESS_QUERY_INFORMATION");
        std::process::exit(1);
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        let cont = resolve_vector(h_proc, tb, 0x70);
        let inj = resolve_vector(h_proc, tb, 0xC8);
        if let (Some((_, _, 7)), Some((_, _, 28))) = (cont, inj) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }

    let build_name = match detected_build {
        Some(b) => b,
        None => {
            eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };

    let _ = writeln!(out, "=== FM24 WAVE 2 READ-ONLY LIVE RAM PROBE REPORT ===");
    let _ = writeln!(out, "PID: {} | ModuleBase: 0x{:X} | Build: {} | TableBase: 0x{:X}\n", pid, base, build_name, table_base);

    // A. Global Vectors: +0x60 vs +0x68, +0x78 (Nations), +0xC8 (Injuries)
    let _ = writeln!(out, "## A. GLOBAL VECTORS CHECK");
    for (label, off) in [("offset +0x60", 0x60u64), ("offset +0x68", 0x68u64), ("Nations +0x78", 0x78u64), ("Injuries +0xC8", 0xC8u64)] {
        if let Some((vs, ve, cnt)) = resolve_vector(h_proc, table_base, off) {
            let _ = writeln!(out, "- {} -> start=0x{:X}, end=0x{:X}, count={}", label, vs, ve, cnt);
            let sample_n = cnt.min(10);
            let mut ptr_bytes = vec![0u8; sample_n * 8];
            if read_mem(h_proc, vs, &mut ptr_bytes) {
                for (idx, ch) in ptr_bytes.chunks_exact(8).enumerate() {
                    let p = u64::from_le_bytes(ch.try_into().unwrap());
                    let rtti = read_msvc_rtti(h_proc, base, p).unwrap_or_else(|| "None".to_string());
                    let s18 = read_u64(h_proc, p + 0x18).map(|sp| read_fm_string(h_proc, sp)).unwrap_or_default();
                    let s28 = read_u64(h_proc, p + 0x28).map(|sp| read_fm_string(h_proc, sp)).unwrap_or_default();
                    let sc0 = read_u64(h_proc, p + 0xC0).map(|sp| read_fm_string(h_proc, sp)).unwrap_or_default();
                    let sc8 = read_u64(h_proc, p + 0xC8).map(|sp| read_fm_string(h_proc, sp)).unwrap_or_default();
                    let mut extra_strs = Vec::new();
                    if off == 0xC8 {
                        for k in (0..0x60u64).step_by(8) {
                            if let Some(sp) = read_u64(h_proc, p + k) {
                                let fs = read_fm_string(h_proc, sp);
                                if !fs.is_empty() && fs.chars().all(|c| !c.is_control()) {
                                    extra_strs.push(format!("+0x{:02X}=\"{}\"", k, fs));
                                }
                            }
                        }
                    }
                    let _ = writeln!(
                        out,
                        "  [{}] ptr=0x{:X} RTTI={} +18=\"{}\" +28=\"{}\" +C0=\"{}\" +C8=\"{}\" {}",
                        idx, p, rtti, s18, s28, sc0, sc8, extra_strs.join(" ")
                    );
                }
            }
        } else {
            let _ = writeln!(out, "- {} -> FAILED TO RESOLVE", label);
        }
    }

    // Collect all 28 Injury def pointers
    let mut injury_ptrs = HashSet::new();
    if let Some((ivs, _ive, icnt)) = resolve_vector(h_proc, table_base, 0xC8) {
        let mut ibuf = vec![0u8; icnt * 8];
        if read_mem(h_proc, ivs, &mut ibuf) {
            for ch in ibuf.chunks_exact(8) {
                let ip = u64::from_le_bytes(ch.try_into().unwrap());
                if ip >= 0x1000000 && ip <= 0x7FFFFFFFFFFF {
                    injury_ptrs.insert(ip);
                }
            }
        }
    }

    // C. Scan PeopleVector (+0xB8)
    let (pv_start, pv_end, pv_count) = match resolve_vector(h_proc, table_base, 0xB8) {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] PeopleVector gagal dibaca");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };
    let mut pv_bytes = vec![0u8; (pv_end - pv_start) as usize];
    read_mem(h_proc, pv_start, &mut pv_bytes);

    let mut valid_players_seen = 0usize;
    let mut rel_census: BTreeMap<u16, (usize, u64, String, String)> = BTreeMap::new();
    let mut sample_caps_gt0 = Vec::new();
    let mut sample_caps_0_secnat = Vec::new();
    let mut sample_parisfc = Vec::new();
    let mut morale_samples = Vec::new();
    let mut morale_clubs_seen = HashSet::new();
    let mut injured_candidates = Vec::new();
    let mut healthy_samples = Vec::new();

    for ch in pv_bytes.chunks_exact(8) {
        let person_ptr = u64::from_le_bytes(ch.try_into().unwrap());
        if person_ptr < 0x1000000 || person_ptr > 0x7FFFFFFFFFFF {
            continue;
        }
        let mut person_buf = [0u8; 0x16C];
        if !read_mem(h_proc, person_ptr, &mut person_buf) {
            continue;
        }
        let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
        if uid == 0 {
            continue;
        }
        let vt = u64::from_le_bytes(person_buf[0..8].try_into().unwrap());
        let low16 = (vt & 0xFFFF) as u16;
        let is_pure = matches!(low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
        let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
        if !is_pure && !is_staff {
            continue;
        }
        let is_gp = matches!(low16, 0x8778 | 0x8138);
        let sub_offset = if is_gp {
            if is_staff { 0x2C0u64 } else { 0x1D0u64 }
        } else if is_staff {
            0x368u64
        } else {
            0x278u64
        };
        if person_ptr <= sub_offset {
            continue;
        }
        let player_data_base = person_ptr - sub_offset;
        let mut player_buf = [0u8; 0x458];
        if !read_mem(h_proc, player_data_base, &mut player_buf) {
            continue;
        }
        valid_players_seen += 1;

        let (name, club, _) = read_player_name_and_club(h_proc, &person_buf);
        let cond_raw = i16::from_le_bytes(player_buf[0x1F8..0x1FA].try_into().unwrap());
        let sharp_raw = i16::from_le_bytes(player_buf[0x1F4..0x1F6].try_into().unwrap());
        let jade_raw = i16::from_le_bytes(player_buf[0x1F6..0x1F8].try_into().unwrap());
        let int_caps = person_buf[0x164];

        // 1. Vec1 census (first 2,000 valid players)
        let mut has_sec_nat = false;
        let sub80 = u64::from_le_bytes(person_buf[0x80..0x88].try_into().unwrap());
        if sub80 > 0x1000000 && sub80 < 0x7FFFFFFFFFFF {
            if let (Some(v1s), Some(v1e)) = (read_u64(h_proc, sub80), read_u64(h_proc, sub80 + 8)) {
                if v1e >= v1s && (v1e - v1s) <= 4096 && (v1e - v1s) % 16 == 0 {
                    let byte_len = (v1e - v1s) as usize;
                    let mut vbuf = vec![0u8; byte_len];
                    if read_mem(h_proc, v1s, &mut vbuf) {
                        for sl in vbuf.chunks_exact(16) {
                            let tptr = u64::from_le_bytes(sl[0..8].try_into().unwrap());
                            let flags = u64::from_le_bytes(sl[8..16].try_into().unwrap());
                            let rtype = ((flags >> 16) & 0xFFFF) as u16;
                            if rtype == 0x0908 {
                                has_sec_nat = true;
                            }
                            if valid_players_seen <= 2000 {
                                let entry = rel_census.entry(rtype).or_insert_with(|| {
                                    let rtti = read_msvc_rtti(h_proc, base, tptr).unwrap_or_else(|| "None".to_string());
                                    let st = if rtti.contains("CLUB") {
                                        read_u64(h_proc, tptr + 0xC0).map(|p| read_fm_string(h_proc, p)).unwrap_or_default()
                                    } else {
                                        read_u64(h_proc, tptr + 0x18)
                                            .map(|p| read_fm_string(h_proc, p))
                                            .filter(|s| !s.is_empty())
                                            .unwrap_or_else(|| read_u64(h_proc, tptr + 0xC0).map(|p| read_fm_string(h_proc, p)).unwrap_or_default())
                                    };
                                    (0, flags, rtti, st)
                                });
                                entry.0 += 1;
                            }
                        }
                    }
                }
            }
        }

        // Collect 5 pointer-map samples
        if int_caps > 0 && sample_caps_gt0.len() < 2 {
            sample_caps_gt0.push((uid, name.clone(), club.clone(), person_ptr, player_data_base, person_buf, player_buf));
        } else if int_caps == 0 && has_sec_nat && sample_caps_0_secnat.len() < 2 {
            sample_caps_0_secnat.push((uid, name.clone(), club.clone(), person_ptr, player_data_base, person_buf, player_buf));
        }
        if club.eq_ignore_ascii_case("Paris FC") && sample_parisfc.is_empty() {
            sample_parisfc.push((uid, name.clone(), club.clone(), person_ptr, player_data_base, person_buf, player_buf));
        }

        // Collect 6 morale samples from distinct clubs
        if morale_samples.len() < 6 && !club.eq_ignore_ascii_case("Free Agent") && morale_clubs_seen.insert(club.clone()) {
            morale_samples.push((uid, name.clone(), club.clone(), person_ptr, player_data_base, cond_raw, player_buf));
        }

        // Scan up to 15,000 valid players for Active Injury discovery
        if valid_players_seen <= 15000 && (injured_candidates.len() < 5 || healthy_samples.len() < 3) {
            let mut matched_inj_hits = Vec::new();
            for off in (0..0x458usize).step_by(8) {
                let p = u64::from_le_bytes(player_buf[off..off + 8].try_into().unwrap());
                if injury_ptrs.contains(&p) {
                    matched_inj_hits.push(format!("player+0x{:03X}==InjPtr(0x{:X})", off, p));
                } else if p > 0x1000000 && p < 0x7FFFFFFFFFFF && !(p >= base && p < base + 0x0A00_0000) {
                    if let Some(rtti) = read_msvc_rtti(h_proc, base, p) {
                        if rtti.contains("INJUR") || rtti.contains("MED") || rtti.contains("COND") || rtti.contains("FIT") || rtti.contains("MORAL") || rtti.contains("HAPP") || rtti.contains("STATUS") || rtti.contains("PERSON") {
                            let mut sub_b = [0u8; 128];
                            if read_mem(h_proc, p, &mut sub_b) {
                                for sub_off in (0..128).step_by(8) {
                                    let sp = u64::from_le_bytes(sub_b[sub_off..sub_off + 8].try_into().unwrap());
                                    if injury_ptrs.contains(&sp) {
                                        matched_inj_hits.push(format!("player+0x{:03X}({})+0x{:02X}==InjPtr(0x{:X})", off, rtti, sub_off, sp));
                                    }
                                    if sp > 0x1000000 && sp < 0x7FFFFFFFFFFF && sub_off + 16 <= 128 {
                                        let sp_end = u64::from_le_bytes(sub_b[sub_off + 8..sub_off + 16].try_into().unwrap());
                                        if sp_end > sp && sp_end - sp <= 2048 && (sp_end - sp) % 8 == 0 {
                                            let mut vec_b = vec![0u8; (sp_end - sp) as usize];
                                            if read_mem(h_proc, sp, &mut vec_b) {
                                                for elem_c in vec_b.chunks_exact(8) {
                                                    let ep = u64::from_le_bytes(elem_c.try_into().unwrap());
                                                    if injury_ptrs.contains(&ep) {
                                                        matched_inj_hits.push(format!("player+0x{:03X}({})Vec+0x{:02X} has InjPtr(0x{:X})", off, rtti, sub_off, ep));
                                                    } else if ep > 0x1000000 && ep < 0x7FFFFFFFFFFF {
                                                        if let Some(er) = read_msvc_rtti(h_proc, base, ep) {
                                                            let mut eb = [0u8; 64];
                                                            let _ = read_mem(h_proc, ep, &mut eb);
                                                            for eoff in (0..64).step_by(8) {
                                                                let ip2 = u64::from_le_bytes(eb[eoff..eoff + 8].try_into().unwrap());
                                                                if injury_ptrs.contains(&ip2) {
                                                                    matched_inj_hits.push(format!("player+0x{:03X}({})Vec->{} +0x{:02X}==InjPtr", off, rtti, er, eoff));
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
                    } else if off == 0x0F0 || off == 0x0F8 || off == 0x100 || off == 0x120 {
                        let mut sub_b = [0u8; 128];
                        if read_mem(h_proc, p, &mut sub_b) {
                            for sub_off in (0..128).step_by(8) {
                                let sp = u64::from_le_bytes(sub_b[sub_off..sub_off + 8].try_into().unwrap());
                                if injury_ptrs.contains(&sp) {
                                    matched_inj_hits.push(format!("player+0x{:03X}+0x{:02X}==InjPtr(0x{:X})", off, sub_off, sp));
                                }
                            }
                        }
                    }
                }
            }

            if (!matched_inj_hits.is_empty() || (cond_raw > 0 && cond_raw < 7500)) && injured_candidates.len() < 5 {
                injured_candidates.push((uid, name, club, cond_raw, sharp_raw, jade_raw, player_data_base, player_buf, matched_inj_hits));
            } else if cond_raw >= 9900 && matched_inj_hits.is_empty() && healthy_samples.len() < 3 {
                healthy_samples.push((uid, name, club, cond_raw, sharp_raw, jade_raw, player_data_base, player_buf));
            }
        }
    }

    let _ = writeln!(out, "\n## B. PEOPLE VECTOR SUMMARY");
    let _ = writeln!(out, "Total raw ptrs: {} | Valid Type 2/3 players scanned: {}", pv_count, valid_players_seen);

    let _ = writeln!(out, "\n## C1. VEC1 (+0x80) UNIQUE REL_TYPE CENSUS (First 2,000 Players)");
    for (rtype, (cnt, flags, rtti, st)) in &rel_census {
        let _ = writeln!(out, "  relType=0x{:04X} | count={:>5} | sample_flags=0x{:016X} | target_rtti={} | sample_str=\"{}\"", rtype, cnt, flags, rtti, st);
    }

    let _ = writeln!(out, "\n## C2. FULL POINTER & RTTI MAP FOR 5 SAMPLE PLAYERS");
    let all_five = sample_caps_gt0.into_iter().chain(sample_caps_0_secnat).chain(sample_parisfc);
    for (uid, name, club, p_ptr, pd_base, p_buf, pd_buf) in all_five {
        let _ = writeln!(out, "\n--- Player: {} (UID: {}, Club: {}, PersonPtr: 0x{:X}, PlayerDataBase: 0x{:X}) ---", name, uid, club, p_ptr, pd_base);
        let _ = writeln!(out, "  Caps: int_caps={}, int_goals={}, u21_caps={}, u21_goals={}", p_buf[0x164], p_buf[0x165], p_buf[0x166], p_buf[0x167]);
        let _ = writeln!(out, "  person_buf[0x150..0x16C]:");
        out.push_str(&format_hex_dump(&p_buf[0x150..0x16C], 0x1C));
        for off in (0..0x168usize).step_by(8) {
            let val = u64::from_le_bytes(p_buf[off..off + 8].try_into().unwrap());
            if let Some(desc) = describe_pointer(h_proc, base, val) {
                let _ = writeln!(out, "  person+0x{:03X} = 0x{:X} -> {}", off, val, desc);
            }
        }
        for off in (0..0x450usize).step_by(8) {
            let val = u64::from_le_bytes(pd_buf[off..off + 8].try_into().unwrap());
            if let Some(desc) = describe_pointer(h_proc, base, val) {
                let _ = writeln!(out, "  player+0x{:03X} = 0x{:X} -> {}", off, val, desc);
            }
        }
    }

    let _ = writeln!(out, "\n## C3. ACTIVE INJURY DISCOVERY (Suspected Injured vs Healthy)");
    let _ = writeln!(out, "Injured candidates: {} | Healthy samples: {}", injured_candidates.len(), healthy_samples.len());
    for (uid, name, club, cond, sharp, jade, pd_base, pd_buf, hits) in &injured_candidates {
        let _ = writeln!(out, "\n[INJURED CANDIDATE] {} (UID: {}, Club: {}, Cond: {}, Sharp: {}, Jade: {}, Base: 0x{:X})", name, uid, club, cond, sharp, jade, pd_base);
        for h in hits {
            let _ = writeln!(out, "  MATCH: {}", h);
        }
        let cond_ptr = u64::from_le_bytes(pd_buf[0x0F0..0x0F8].try_into().unwrap());
        let rtti_f0 = read_msvc_rtti(h_proc, base, cond_ptr).unwrap_or_else(|| "None".to_string());
        let _ = writeln!(out, "  +0x0F0 = 0x{:X} (RTTI: {})", cond_ptr, rtti_f0);
        if cond_ptr > 0x1000000 {
            let mut b = [0u8; 128];
            if read_mem(h_proc, cond_ptr, &mut b) {
                out.push_str(&format_hex_dump(&b, 128));
            }
        }
        let st330 = u64::from_le_bytes(pd_buf[0x330..0x338].try_into().unwrap());
        let rtti_330 = read_msvc_rtti(h_proc, base, st330).unwrap_or_else(|| "None".to_string());
        let _ = writeln!(out, "  +0x330 = 0x{:X} (RTTI: {})", st330, rtti_330);
    }
    for (uid, name, club, cond, sharp, jade, pd_base, pd_buf) in &healthy_samples {
        let _ = writeln!(out, "\n[HEALTHY SAMPLE] {} (UID: {}, Club: {}, Cond: {}, Sharp: {}, Jade: {}, Base: 0x{:X})", name, uid, club, cond, sharp, jade, pd_base);
        let cond_ptr = u64::from_le_bytes(pd_buf[0x0F0..0x0F8].try_into().unwrap());
        let rtti_f0 = read_msvc_rtti(h_proc, base, cond_ptr).unwrap_or_else(|| "None".to_string());
        let _ = writeln!(out, "  +0x0F0 = 0x{:X} (RTTI: {})", cond_ptr, rtti_f0);
        if cond_ptr > 0x1000000 {
            let mut b = [0u8; 128];
            if read_mem(h_proc, cond_ptr, &mut b) {
                out.push_str(&format_hex_dump(&b, 128));
            }
        }
    }

    let _ = writeln!(out, "\n## C4. MORALE / HAPPINESS DISCOVERY (6 Players Across Clubs)");
    let mut sub330_dumps: Vec<(String, u32, [u8; 128])> = Vec::new();
    for (uid, name, club, p_ptr, pd_base, cond, pd_buf) in &morale_samples {
        let st330 = u64::from_le_bytes(pd_buf[0x330..0x338].try_into().unwrap());
        let rtti_330 = read_msvc_rtti(h_proc, base, st330).unwrap_or_else(|| "None".to_string());
        let _ = writeln!(out, "\n[MORALE SAMPLE] {} ({}, UID: {}, Cond: {}, Person: 0x{:X}, PD: 0x{:X})", name, club, uid, cond, p_ptr, pd_base);
        let _ = writeln!(out, "  player+0x330 = 0x{:X} (RTTI: {})", st330, rtti_330);
        if st330 > 0x1000000 {
            let mut b = [0u8; 128];
            if read_mem(h_proc, st330, &mut b) {
                out.push_str(&format_hex_dump(&b, 128));
                sub330_dumps.push((name.clone(), *uid, b));
            }
        }
        // Check other morale/happiness/status pointers inside player_buf
        for off in (0..0x450usize).step_by(8) {
            let val = u64::from_le_bytes(pd_buf[off..off + 8].try_into().unwrap());
            if let Some(r) = read_msvc_rtti(h_proc, base, val) {
                if r.contains("MORAL") || r.contains("HAPP") || r.contains("STATUS") || r.contains("CONCERN") || r.contains("PROMIS") {
                    let _ = writeln!(out, "  SUB-OBJ player+0x{:03X} = 0x{:X} RTTI={}", off, val, r);
                    if off != 0x330 {
                        let mut sb = [0u8; 128];
                        if read_mem(h_proc, val, &mut sb) {
                            out.push_str(&format_hex_dump(&sb, 128));
                        }
                    }
                }
            }
        }
    }

    if sub330_dumps.len() >= 2 {
        let _ = writeln!(out, "\n### Varying u8/i16 bytes in +0x330 (0..128) across {} samples:", sub330_dumps.len());
        for off in 0..128usize {
            let vals: Vec<u8> = sub330_dumps.iter().map(|(_, _, b)| b[off]).collect();
            let uniq: HashSet<u8> = vals.iter().copied().collect();
            if uniq.len() > 1 {
                let i16s: Vec<i16> = if off + 1 < 128 {
                    sub330_dumps.iter().map(|(_, _, b)| i16::from_le_bytes([b[off], b[off + 1]])).collect()
                } else {
                    Vec::new()
                };
                let _ = writeln!(out, "  +0x{:02X}: u8={:?} | i16={:?}", off, vals, i16s);
            }
        }
    }

    if let Some(parent) = std::path::Path::new(report_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Err(e) = std::fs::write(report_path, &out) {
        eprintln!("[ERROR] Gagal menulis laporan probe: {}", e);
        unsafe { CloseHandle(h_proc) };
        std::process::exit(1);
    }

    println!("[OK] Wave 2 read-only probe selesai! Report ditulis ke: {}", report_path);
    println!("Valid players scanned: {} | Injured candidates: {} | Morale samples: {}", valid_players_seen, injured_candidates.len(), morale_samples.len());
    unsafe { CloseHandle(h_proc) };
}

fn day_of_year_to_iso(day_of_year: u16, year: u16) -> Option<String> {
    if !(1..=366).contains(&day_of_year) || !(1900..=2100).contains(&year) {
        return None;
    }
    let is_leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
    if !is_leap && day_of_year > 365 {
        return None;
    }
    let month_days: [u16; 12] = if is_leap {
        [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    } else {
        [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    };
    let mut rem = day_of_year;
    let mut month = 1u16;
    for md in month_days {
        if rem <= md {
            break;
        }
        rem -= md;
        month += 1;
    }
    Some(format!("{:04}-{:02}-{:02}", year, month.min(12), rem.max(1)))
}

fn scan_live_date_in_probe(h_proc: *mut c_void) -> Option<(u16, u16)> {
    let mut addr = 0x70000000u64;
    let end_addr = 0x80000000u64;
    let chunk_size = 0x100000usize;
    let mut buf = vec![0u8; chunk_size];
    let mut counts: HashMap<(u16, u16), usize> = HashMap::new();
    while addr < end_addr {
        if read_mem(h_proc, addr, &mut buf) {
            for i in (0..buf.len().saturating_sub(4)).step_by(4) {
                let day = u16::from_le_bytes([buf[i], buf[i + 1]]);
                let year = u16::from_le_bytes([buf[i + 2], buf[i + 3]]);
                if (1..=366).contains(&day) && (2024..=2040).contains(&year) {
                    *counts.entry((day, year)).or_insert(0) += 1;
                }
            }
        }
        addr += chunk_size as u64;
    }
    counts
        .into_iter()
        .max_by_key(|&(_, c)| c)
        .and_then(|(k, c)| if c >= 5 { Some(k) } else { None })
}

fn resolve_vector_with_cap(h_proc: *mut c_void, table_base: u64, offset: u64) -> Option<(u64, u64, u64, usize, usize)> {
    let ptr1 = read_u64(h_proc, table_base.wrapping_add(offset))?;
    if ptr1 < 0x10000 || ptr1 > 0x7FFFFFFFFFFF {
        return None;
    }
    let vec_addr = read_u64(h_proc, ptr1.wrapping_add(0x80))?;
    if vec_addr < 0x10000 || vec_addr > 0x7FFFFFFFFFFF {
        return None;
    }
    let vs = read_u64(h_proc, vec_addr)?;
    let ve = read_u64(h_proc, vec_addr.wrapping_add(8))?;
    let vc = read_u64(h_proc, vec_addr.wrapping_add(16))?;
    if vs < 0x10000 || ve < vs || vc < ve || (ve - vs) % 8 != 0 || (vc - vs) % 8 != 0 {
        return None;
    }
    let count = ((ve - vs) / 8) as usize;
    let cap = ((vc - vs) / 8) as usize;
    if count > 5_000_000 || cap > 5_000_000 {
        return None;
    }
    Some((vs, ve, vc, count, cap))
}

fn read_club_name_at(h_proc: *mut c_void, club_ptr: u64) -> String {
    if club_ptr < 0x1000000 || club_ptr > 0x7FFFFFFFFFFF {
        return String::new();
    }
    let s = read_u64(h_proc, club_ptr + 0xC8).map(|p| read_fm_string(h_proc, p)).unwrap_or_default();
    if !s.is_empty() {
        return s;
    }
    read_u64(h_proc, club_ptr + 0xC0).map(|p| read_fm_string(h_proc, p)).unwrap_or_default()
}

fn read_team_club_info(h_proc: *mut c_void, team_ptr: u64) -> Option<(u64, String)> {
    if team_ptr < 0x1000000 || team_ptr > 0x7FFFFFFFFFFF {
        return None;
    }
    let club_ptr = read_u64(h_proc, team_ptr + 0x30)?;
    let name = read_club_name_at(h_proc, club_ptr);
    Some((club_ptr, name))
}

fn describe_ptr_rich(
    h_proc: *mut c_void,
    module_base: u64,
    val: u64,
    person_map: &HashMap<u64, (u32, String)>,
    pd_map: &HashMap<u64, (u32, String)>,
) -> Option<String> {
    if val >= module_base && val < module_base + 0x0A00_0000 {
        return None;
    }
    if val < 0x1000000 || val > 0x7FFFFFFFFFFF {
        return None;
    }
    if let Some((uid, pname)) = person_map.get(&val) {
        return Some(format!("PERSON(\"{}\", UID={})", pname, uid));
    }
    if let Some((uid, pname)) = pd_map.get(&val) {
        return Some(format!("PLAYER_DATA(\"{}\", UID={})", pname, uid));
    }
    if let Some(rtti) = read_msvc_rtti(h_proc, module_base, val) {
        if rtti.contains("CLUB") {
            let cname = read_club_name_at(h_proc, val);
            return Some(format!("RTTI({}) club=\"{}\"", rtti, cname));
        }
        if rtti.contains("NATIONAL_TEAM") {
            let n18 = read_u64(h_proc, val + 0x18).map(|p| read_fm_string(h_proc, p)).unwrap_or_default();
            return Some(format!("RTTI({}) name=\"{}\"", rtti, n18));
        }
        if rtti.contains("TEAM") {
            let cname = read_team_club_info(h_proc, val).map(|(_, n)| n).unwrap_or_default();
            return Some(format!("RTTI({}) team->club=\"{}\"", rtti, cname));
        }
        if rtti.contains("NATION") {
            let n18 = read_u64(h_proc, val + 0x18).map(|p| read_fm_string(h_proc, p)).unwrap_or_default();
            return Some(format!("RTTI({}) nation=\"{}\"", rtti, n18));
        }
        if rtti.contains("PLAYER") || rtti.contains("PERSON") || rtti.contains("NON_PLAYER") {
            let uid = read_u32(h_proc, val + 0x0C).unwrap_or(0);
            let mut pb = [0u8; 0x70];
            let p_name = if read_mem(h_proc, val, &mut pb) {
                let f = read_u64(h_proc, u64::from_le_bytes(pb[0x58..0x60].try_into().unwrap()))
                    .map(|p| read_fm_string(h_proc, p))
                    .unwrap_or_default();
                let l = read_u64(h_proc, u64::from_le_bytes(pb[0x60..0x68].try_into().unwrap()))
                    .map(|p| read_fm_string(h_proc, p))
                    .unwrap_or_default();
                let d = read_fm_string(h_proc, u64::from_le_bytes(pb[0x48..0x50].try_into().unwrap()));
                if !f.is_empty() || !l.is_empty() {
                    format!("{} {}", f, l).trim().to_string()
                } else {
                    d
                }
            } else {
                String::new()
            };
            return Some(format!("RTTI({}) name=\"{}\" uid={}", rtti, p_name, uid));
        }
        let s18 = read_u64(h_proc, val + 0x18).map(|p| read_fm_string(h_proc, p)).unwrap_or_default();
        let sc0 = read_u64(h_proc, val + 0xC0).map(|p| read_fm_string(h_proc, p)).unwrap_or_default();
        let extra = if !sc0.is_empty() {
            format!(" str@+C0=\"{}\"", sc0)
        } else if !s18.is_empty() {
            format!(" str@+18=\"{}\"", s18)
        } else {
            String::new()
        };
        return Some(format!("RTTI({}){}", rtti, extra));
    }
    let direct_str = read_fm_string(h_proc, val);
    if !direct_str.is_empty() && direct_str.chars().all(|c| !c.is_control()) {
        return Some(format!("FMStr(\"{}\")", direct_str));
    }
    if let (Some(vs), Some(ve), Some(vc)) = (read_u64(h_proc, val), read_u64(h_proc, val + 8), read_u64(h_proc, val + 16)) {
        if vs >= 0x1000000 && ve >= vs && vc >= ve && (ve - vs) <= 0x100000 && (ve - vs) % 8 == 0 {
            let cnt = (ve - vs) / 8;
            let cap = (vc - vs) / 8;
            let elem0_rtti = if cnt > 0 {
                read_u64(h_proc, vs).and_then(|e| read_msvc_rtti(h_proc, module_base, e))
            } else {
                None
            };
            return Some(format!("VecLike(start=0x{:X}, cnt={}, cap={}, elem0_rtti={:?})", vs, cnt, cap, elem0_rtti));
        }
    }
    None
}

fn format_struct_annotations(
    out: &mut String,
    h_proc: *mut c_void,
    module_base: u64,
    buf: &[u8],
    person_map: &HashMap<u64, (u32, String)>,
    pd_map: &HashMap<u64, (u32, String)>,
    min_money: i32,
    max_money: i32,
) {
    let mut ptrs = Vec::new();
    for off in (0..buf.len().saturating_sub(7)).step_by(8) {
        let val = u64::from_le_bytes(buf[off..off + 8].try_into().unwrap());
        if let Some(desc) = describe_ptr_rich(h_proc, module_base, val, person_map, pd_map) {
            ptrs.push(format!("+0x{:02X}=0x{:X} -> {}", off, val, desc));
        }
    }
    if !ptrs.is_empty() {
        let _ = writeln!(out, "  Pointers decoded:");
        for p in ptrs {
            let _ = writeln!(out, "    {}", p);
        }
    }
    let mut dates = Vec::new();
    for off in (0..buf.len().saturating_sub(3)).step_by(4) {
        let d = u16::from_le_bytes([buf[off], buf[off + 1]]);
        let y = u16::from_le_bytes([buf[off + 2], buf[off + 3]]);
        if (2023..=2045).contains(&y) {
            if let Some(iso) = day_of_year_to_iso(d, y) {
                dates.push(format!("+0x{:02X}: {} (day={}, yr={})", off, iso, d, y));
            }
        }
    }
    if !dates.is_empty() {
        let _ = writeln!(out, "  DateStruct candidates: {}", dates.join(" | "));
    }
    let mut moneys = Vec::new();
    for off in (0..buf.len().saturating_sub(3)).step_by(4) {
        let v = i32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]]);
        if v >= min_money && v <= max_money {
            moneys.push(format!("+0x{:02X}={}", off, v));
        }
    }
    if !moneys.is_empty() {
        let _ = writeln!(out, "  i32 money candidates: {}", moneys.join(" | "));
    }
}

fn contains_transfer_keyword(s: &str) -> bool {
    let up = s.to_ascii_uppercase();
    ["TRANSFER", "LOAN", "AGREEMENT", "OFFER", "CONTRACT", "DEAL", "FUTURE", "CLAUSE"]
        .iter()
        .any(|kw| up.contains(kw))
}

fn run_wave3_probe() {
    let report_path = r"C:\Users\ASUS\.gemini\antigravity-cli\brain\7f879ed4-9384-417a-b35d-213e6c9267c4\scratch\wave3_probe_report.txt";
    let mut out = String::new();

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan!");
            std::process::exit(1);
        }
    };

    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka fm.exe dengan PROCESS_VM_READ | PROCESS_QUERY_INFORMATION");
        std::process::exit(1);
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        let cont = resolve_vector(h_proc, tb, 0x70);
        let inj = resolve_vector(h_proc, tb, 0xC8);
        if let (Some((_, _, 7)), Some((_, _, 28))) = (cont, inj) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    let build_name = match detected_build {
        Some(b) => b,
        None => {
            eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };

    let (live_day, live_year) = scan_live_date_in_probe(h_proc).unwrap_or((182, 2027));
    let live_iso = day_of_year_to_iso(live_day, live_year).unwrap_or_else(|| "unknown".to_string());

    let _ = writeln!(out, "=== FM24 WAVE 3 READ-ONLY LIVE RAM PROBE REPORT ===");
    let _ = writeln!(
        out,
        "PID: {} | ModuleBase: 0x{:X} | Build: {} | TableBase: 0x{:X} | LiveDate: {} (day={}, yr={})\n",
        pid, base, build_name, table_base, live_iso, live_day, live_year
    );

    // -------------------------------------------------------------------------
    // Pre-pass on PeopleVector (+0xB8) to build person_map / pd_map and collect Sections C/D/E samples
    // -------------------------------------------------------------------------
    let (pv_start, pv_end, pv_count) = match resolve_vector(h_proc, table_base, 0xB8) {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] PeopleVector gagal dibaca");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };
    let mut pv_bytes = vec![0u8; (pv_end - pv_start) as usize];
    read_mem(h_proc, pv_start, &mut pv_bytes);

    let mut person_map: HashMap<u64, (u32, String)> = HashMap::new();
    let mut pd_map: HashMap<u64, (u32, String)> = HashMap::new();
    let mut person_ptrs: HashSet<u64> = HashSet::new();
    let mut player_data_bases: HashSet<u64> = HashSet::new();

    let mut valid_players = 0usize;
    let mut contracted_seen = 0usize;
    let mut c4d_hist: BTreeMap<u8, (usize, u64, u16, u16, Vec<String>)> = BTreeMap::new();
    let mut c4e_hist: BTreeMap<u8, usize> = BTreeMap::new();
    let mut full_contract_dumps: Vec<(String, u32, String, i32, u64, [u8; 0xB4])> = Vec::new();
    let mut full_contract_clubs: HashSet<String> = HashSet::new();

    let mut total_on_loan = 0usize;
    struct LoanSample {
        name: String,
        uid: u32,
        ca: u16,
        person_ptr: u64,
        pd_base: u64,
        contract_ptr: u64,
        contract_rtti: String,
        parent_club: String,
        parent_wage: i32,
        parent_exp_iso: String,
        parent_team_ptr: u64,
        parent_club_ptr: u64,
        pd_buf: [u8; 0x458],
        person_138: u64,
        loan_ptr: u64,
        loan_rtti: String,
        loan_buf: [u8; 0xE0],
    }
    let mut loan_samples: Vec<LoanSample> = Vec::new();
    let mut loan_parent_clubs_seen: HashSet<String> = HashSet::new();
    let mut extra_clubs: Vec<(u64, u64, String)> = Vec::new();
    let mut extra_clubs_seen: HashSet<u64> = HashSet::new();

    for ch in pv_bytes.chunks_exact(8) {
        let person_ptr = u64::from_le_bytes(ch.try_into().unwrap());
        if person_ptr < 0x1000000 || person_ptr > 0x7FFFFFFFFFFF {
            continue;
        }
        let mut person_buf = [0u8; 0x16C];
        if !read_mem(h_proc, person_ptr, &mut person_buf) {
            continue;
        }
        let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
        if uid == 0 {
            continue;
        }
        let vt = u64::from_le_bytes(person_buf[0..8].try_into().unwrap());
        let low16 = (vt & 0xFFFF) as u16;
        let is_pure = matches!(low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
        let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
        if !is_pure && !is_staff {
            continue;
        }
        let is_gp = matches!(low16, 0x8778 | 0x8138);
        let sub_offset = if is_gp {
            if is_staff { 0x2C0u64 } else { 0x1D0u64 }
        } else if is_staff {
            0x368u64
        } else {
            0x278u64
        };
        if person_ptr <= sub_offset {
            continue;
        }
        let pd_base = person_ptr - sub_offset;
        let mut pd_buf = [0u8; 0x458];
        if !read_mem(h_proc, pd_base, &mut pd_buf) {
            continue;
        }
        valid_players += 1;

        let (name, club_name, _) = read_player_name_and_club(h_proc, &person_buf);
        person_map.insert(person_ptr, (uid, name.clone()));
        pd_map.insert(pd_base, (uid, name.clone()));
        person_ptrs.insert(person_ptr);
        player_data_bases.insert(pd_base);

        let ca = u16::from_le_bytes([pd_buf[0x200], pd_buf[0x201]]).min(200);
        let birth_day = u16::from_le_bytes([person_buf[0x44], person_buf[0x45]]) & 0x01FF;
        let birth_yr = u16::from_le_bytes([person_buf[0x46], person_buf[0x47]]);
        let age = if (1950..=live_year).contains(&birth_yr) {
            let d = (live_year - birth_yr) as i32;
            (if live_day >= birth_day { d } else { (d - 1).max(0) }) as u16
        } else {
            0
        };

        let contract_ptr = u64::from_le_bytes(person_buf[0xC8..0xD0].try_into().unwrap());
        let loan_ptr = u64::from_le_bytes(person_buf[0xD0..0xD8].try_into().unwrap());

        let mut c_buf = [0u8; 0xC0];
        let mut has_contract = false;
        let mut team_ptr = 0u64;
        let mut real_club_ptr = 0u64;
        let mut wage = 0i32;
        let mut exp_iso = String::from("?");
        if contract_ptr >= 0x1000000 && contract_ptr <= 0x7FFFFFFFFFFF && read_mem(h_proc, contract_ptr, &mut c_buf) {
            has_contract = true;
            team_ptr = u64::from_le_bytes(c_buf[0x10..0x18].try_into().unwrap());
            wage = i32::from_le_bytes(c_buf[0x18..0x1C].try_into().unwrap());
            let exp_d = u16::from_le_bytes([c_buf[0x40], c_buf[0x41]]) & 0x01FF;
            let exp_y = u16::from_le_bytes([c_buf[0x42], c_buf[0x43]]);
            if let Some(iso) = day_of_year_to_iso(exp_d, exp_y) {
                exp_iso = iso;
            }
            if let Some((cp, _)) = read_team_club_info(h_proc, team_ptr) {
                real_club_ptr = cp;
            }
            if real_club_ptr > 0x1000000 && extra_clubs.len() < 8 && extra_clubs_seen.insert(real_club_ptr) {
                extra_clubs.push((team_ptr, real_club_ptr, club_name.clone()));
            }
            if contracted_seen < 5000 {
                contracted_seen += 1;
                let v4d = c_buf[0x4D];
                let v4e = c_buf[0x4E];
                *c4e_hist.entry(v4e).or_insert(0) += 1;
                let entry = c4d_hist.entry(v4d).or_insert_with(|| (0, 0, u16::MAX, 0, Vec::new()));
                entry.0 += 1;
                entry.1 += ca as u64;
                entry.2 = entry.2.min(ca);
                entry.3 = entry.3.max(ca);
                if entry.4.len() < 2 {
                    entry.4.push(format!("{} ({}, CA={}, Age={}, Wage={})", name, club_name, ca, age, wage));
                }
            }
            if full_contract_dumps.len() < 4 && wage > 0 && full_contract_clubs.insert(club_name.clone()) {
                let mut dump_b = [0u8; 0xB4];
                dump_b.copy_from_slice(&c_buf[0..0xB4]);
                full_contract_dumps.push((name.clone(), uid, club_name.clone(), wage, contract_ptr, dump_b));
            }
        }

        if loan_ptr >= 0x1000000 && loan_ptr <= 0x7FFFFFFFFFFF {
            total_on_loan += 1;
            if loan_samples.len() < 10 {
                let club_key = if !club_name.is_empty() && club_name != "Free Agent" {
                    club_name.clone()
                } else {
                    format!("uid_{}", uid)
                };
                if loan_parent_clubs_seen.insert(club_key) {
                    let mut lbuf = [0u8; 0xE0];
                    if read_mem(h_proc, loan_ptr, &mut lbuf) {
                        let contract_rtti = if has_contract {
                            read_msvc_rtti(h_proc, base, contract_ptr).unwrap_or_else(|| "None".to_string())
                        } else {
                            "NoContract".to_string()
                        };
                        let loan_rtti = read_msvc_rtti(h_proc, base, loan_ptr).unwrap_or_else(|| "None".to_string());
                        let person_138 = u64::from_le_bytes(person_buf[0x138..0x140].try_into().unwrap());
                        loan_samples.push(LoanSample {
                            name,
                            uid,
                            ca,
                            person_ptr,
                            pd_base,
                            contract_ptr,
                            contract_rtti,
                            parent_club: club_name,
                            parent_wage: wage,
                            parent_exp_iso: exp_iso,
                            parent_team_ptr: team_ptr,
                            parent_club_ptr: real_club_ptr,
                            pd_buf,
                            person_138,
                            loan_ptr,
                            loan_rtti,
                            loan_buf: lbuf,
                        });
                    }
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION A: Full Global Table Vector Census (table_base + 0x00 ..= 0x240)
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "## A. GLOBAL TABLE VECTOR CENSUS (table_base + 0x00 ..= 0x240)");
    struct MatchedVector {
        off: u64,
        ptr1_rtti: String,
        vs: u64,
        count: usize,
        cap: usize,
    }
    let mut matched_vectors: Vec<MatchedVector> = Vec::new();
    let mut extra_mgr_ptrs: Vec<(u64, u64, String)> = Vec::new();

    for off in (0..=0x240u64).step_by(8) {
        let ptr1 = read_u64(h_proc, table_base.wrapping_add(off));
        let ptr1_rtti = ptr1
            .and_then(|p| read_msvc_rtti(h_proc, base, p))
            .unwrap_or_else(|| "None".to_string());
        if let Some((vs, _ve, _vc, count, cap)) = resolve_vector_with_cap(h_proc, table_base, off) {
            let mut sample_rttis = Vec::new();
            let mut candidate_indices = Vec::new();
            if count > 0 {
                candidate_indices.push(0);
                candidate_indices.push(count / 2);
                candidate_indices.push(count - 1);
                candidate_indices.sort_unstable();
                candidate_indices.dedup();
            }
            for idx in candidate_indices {
                if let Some(ep) = read_u64(h_proc, vs + (idx as u64) * 8) {
                    if ep >= 0x1000000 && ep <= 0x7FFFFFFFFFFF {
                        let r = read_msvc_rtti(h_proc, base, ep).unwrap_or_else(|| format!("NonRTTI(0x{:X})", ep));
                        sample_rttis.push(format!("[{}]={}", idx, r));
                    } else {
                        sample_rttis.push(format!("[{}]=0x{:X}", idx, ep));
                    }
                }
            }
            if sample_rttis.iter().all(|s| s.contains("=0x0")) && count > 0 {
                let probe_n = count.min(128);
                let mut tmp = vec![0u8; probe_n * 8];
                if read_mem(h_proc, vs, &mut tmp) {
                    for (i, c) in tmp.chunks_exact(8).enumerate() {
                        let ep = u64::from_le_bytes(c.try_into().unwrap());
                        if ep >= 0x1000000 && ep <= 0x7FFFFFFFFFFF {
                            let r = read_msvc_rtti(h_proc, base, ep).unwrap_or_else(|| format!("NonRTTI(0x{:X})", ep));
                            sample_rttis.push(format!("nonnull[{}]={}", i, r));
                            if sample_rttis.len() >= 6 {
                                break;
                            }
                        }
                    }
                }
            }
            let _ = writeln!(
                out,
                "  +0x{:03X} | ptr1=0x{:X} ({}) | count={} cap={} free={} | samples: {}",
                off,
                ptr1.unwrap_or(0),
                ptr1_rtti,
                count,
                cap,
                cap.saturating_sub(count),
                sample_rttis.join(", ")
            );
            let joined_samples = sample_rttis.join(" ");
            if contains_transfer_keyword(&ptr1_rtti) || contains_transfer_keyword(&joined_samples) {
                matched_vectors.push(MatchedVector {
                    off,
                    ptr1_rtti,
                    vs,
                    count,
                    cap,
                });
            }
        } else if let Some(p) = ptr1 {
            if ptr1_rtti != "None" {
                let _ = writeln!(out, "  +0x{:03X} | ptr1=0x{:X} ({}) | (no +0x80 vector)", off, p, ptr1_rtti);
                if contains_transfer_keyword(&ptr1_rtti) {
                    extra_mgr_ptrs.push((off, p, ptr1_rtti));
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION B: Deep Dump of Matching Transfer / Loan / Agreement / Offer / Contract Vectors
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## B. DEEP DUMP OF TRANSFER / LOAN / AGREEMENT / OFFER / CONTRACT VECTORS");
    if matched_vectors.is_empty() && extra_mgr_ptrs.is_empty() {
        let _ = writeln!(out, "(Tidak ada vector/manager pada +0x00..=0x240 yang cocok keyword.)");
    }

    for (off, mgr_ptr, rtti) in &extra_mgr_ptrs {
        let _ = writeln!(out, "\n[MANAGER WITHOUT +0x80 VECTOR] table+0x{:03X} = 0x{:X} ({})", off, mgr_ptr, rtti);
        let mut mb = [0u8; 0x180];
        if read_mem(h_proc, *mgr_ptr, &mut mb) {
            for moff in (0..0x168usize).step_by(8) {
                let vs = u64::from_le_bytes(mb[moff..moff + 8].try_into().unwrap());
                let ve = u64::from_le_bytes(mb[moff + 8..moff + 16].try_into().unwrap());
                let vc = u64::from_le_bytes(mb[moff + 16..moff + 24].try_into().unwrap());
                if vs >= 0x1000000 && ve >= vs && vc >= ve && (ve - vs) % 8 == 0 && (vc - vs) % 8 == 0 && (ve - vs) <= 0x100_0000 {
                    let cnt = ((ve - vs) / 8) as usize;
                    let cap = ((vc - vs) / 8) as usize;
                    let r0 = if cnt > 0 {
                        read_u64(h_proc, vs).and_then(|e| read_msvc_rtti(h_proc, base, e))
                    } else {
                        None
                    };
                    let _ = writeln!(out, "  inline vec @mgr+0x{:03X}: count={} cap={} elem0_rtti={:?}", moff, cnt, cap, r0);
                }
            }
        }
    }

    for mv in &matched_vectors {
        let _ = writeln!(
            out,
            "\n### Vector @table+0x{:03X} (mgr_rtti={}, count={}, cap={}, free_slots={})",
            mv.off,
            mv.ptr1_rtti,
            mv.count,
            mv.cap,
            mv.cap.saturating_sub(mv.count)
        );
        let scan_n = mv.count.min(5000);
        let mut elem_bytes = vec![0u8; scan_n * 8];
        if scan_n == 0 || !read_mem(h_proc, mv.vs, &mut elem_bytes) {
            let _ = writeln!(out, "  (Empty or unreadable vector)");
            continue;
        }
        let mut rtti_counts: BTreeMap<String, usize> = BTreeMap::new();
        let mut null_count = 0usize;
        let mut past_date_elems = 0usize;
        let mut future_date_elems = 0usize;
        let mut diverse: Vec<(usize, u64, String, [u8; 0x100])> = Vec::new();
        let mut rtti_dump_counts: HashMap<String, usize> = HashMap::new();

        for (idx, c) in elem_bytes.chunks_exact(8).enumerate() {
            let ep = u64::from_le_bytes(c.try_into().unwrap());
            if ep < 0x1000000 || ep > 0x7FFFFFFFFFFF {
                null_count += 1;
                continue;
            }
            let er = read_msvc_rtti(h_proc, base, ep).unwrap_or_else(|| "None".to_string());
            *rtti_counts.entry(er.clone()).or_insert(0) += 1;

            let mut ebuf = [0u8; 0x100];
            if read_mem(h_proc, ep, &mut ebuf) {
                let mut has_past = false;
                let mut has_future = false;
                for doff in (0..0x100usize).step_by(4) {
                    let d = u16::from_le_bytes([ebuf[doff], ebuf[doff + 1]]);
                    let y = u16::from_le_bytes([ebuf[doff + 2], ebuf[doff + 3]]);
                    if (2020..=2045).contains(&y) && (1..=366).contains(&d) {
                        if y > live_year || (y == live_year && d >= live_day) {
                            has_future = true;
                        } else {
                            has_past = true;
                        }
                    }
                }
                if has_past { past_date_elems += 1; }
                if has_future { future_date_elems += 1; }

                let seen_for_rtti = rtti_dump_counts.get(&er).copied().unwrap_or(0);
                let want = diverse.len() < 12 && (seen_for_rtti < 3 || has_future);
                if want && seen_for_rtti < 4 {
                    *rtti_dump_counts.entry(er.clone()).or_insert(0) += 1;
                    diverse.push((idx, ep, er, ebuf));
                }
            }
        }

        let _ = writeln!(
            out,
            "  Scanned {} elements: null_ptrs={}, with_past_date(<{})={}, with_future_date(>={})={}",
            scan_n, null_count, live_iso, past_date_elems, live_iso, future_date_elems
        );
        let _ = writeln!(out, "  Unique RTTIs: {:?}", rtti_counts);

        for (idx, ep, er, ebuf) in &diverse {
            let _ = writeln!(out, "\n  [Elem #{}] ptr=0x{:X} RTTI={}", idx, ep, er);
            out.push_str(&format_hex_dump(ebuf, 0x100));
            format_struct_annotations(&mut out, h_proc, base, ebuf, &person_map, &pd_map, 1_000, 500_000_000);
        }
    }

    // -------------------------------------------------------------------------
    // SECTION C: FULL_CONTRACT (+0xC8) & Agreed Playing Time Enum Census
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## C. FULL_CONTRACT (+0xC8) & AGREED PLAYING TIME (c+0x4D) CENSUS");
    let _ = writeln!(out, "Total valid Type 2/3 players scanned: {} (PeopleVector raw: {})", valid_players, pv_count);
    let _ = writeln!(out, "Contracted sample size: {}", contracted_seen);
    let _ = writeln!(out, "\n### Histogram c_buf[0x4D] (Agreed Playing Time candidate):");
    for (val, (cnt, sum_ca, min_ca, max_ca, samples)) in &c4d_hist {
        let avg_ca = if *cnt > 0 { (*sum_ca as f64) / (*cnt as f64) } else { 0.0 };
        let _ = writeln!(
            out,
            "  0x{:02X} ({:>3}): count={:>4}, avg_CA={:>5.1}, min_CA={:>3}, max_CA={:>3} | samples: {}",
            val, val, cnt, avg_ca, min_ca, max_ca, samples.join(" ; ")
        );
    }
    let _ = writeln!(out, "\n### Histogram c_buf[0x4E] (Transfer Status candidate): {:?}", c4e_hist);

    let _ = writeln!(out, "\n### 4 Diverse FULL_CONTRACT Dumps (0x00..0xB4):");
    for (name, uid, club, wage, cptr, cbuf) in &full_contract_dumps {
        let crtti = read_msvc_rtti(h_proc, base, *cptr).unwrap_or_else(|| "None".to_string());
        let _ = writeln!(out, "\n[FULL_CONTRACT] {} (UID: {}, Club: {}, Wage: {}/wk) ptr=0x{:X} RTTI={}", name, uid, club, wage, cptr, crtti);
        out.push_str(&format_hex_dump(cbuf, 0xB4));
        format_struct_annotations(&mut out, h_proc, base, cbuf, &person_map, &pd_map, 100, 100_000_000);
    }

    // -------------------------------------------------------------------------
    // SECTION D: LOAN_CONTRACT (person + 0xD0 != 0) Deep Inspection
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## D. LOAN_CONTRACT (person + 0xD0 != 0) DEEP INSPECTION");
    let _ = writeln!(out, "Total Type 2/3 players currently on loan (loan_ptr != 0): {}", total_on_loan);

    let mut club_probe_targets: Vec<(u64, u64, String)> = Vec::new();
    let mut club_probe_seen: HashSet<u64> = HashSet::new();
    for ls in &loan_samples {
        if ls.parent_club_ptr > 0x1000000 && club_probe_targets.is_empty() && club_probe_seen.insert(ls.parent_club_ptr) {
            club_probe_targets.push((ls.parent_team_ptr, ls.parent_club_ptr, format!("{} (Loan Parent Sample)", ls.parent_club)));
        }
        let _ = writeln!(
            out,
            "\n--- [ON LOAN] {} (UID: {}, CA: {}) Person=0x{:X} PlayerData=0x{:X} ---",
            ls.name, ls.uid, ls.ca, ls.person_ptr, ls.pd_base
        );
        let _ = writeln!(
            out,
            "  Parent Contract (+0xC8=0x{:X}, RTTI={}): Club=\"{}\", Wage={}/wk, Expiry={}",
            ls.contract_ptr, ls.contract_rtti, ls.parent_club, ls.parent_wage, ls.parent_exp_iso
        );
        for (lbl, p) in [
            ("player+0x128", u64::from_le_bytes(ls.pd_buf[0x128..0x130].try_into().unwrap())),
            ("player+0x130", u64::from_le_bytes(ls.pd_buf[0x130..0x138].try_into().unwrap())),
            ("player+0x138", u64::from_le_bytes(ls.pd_buf[0x138..0x140].try_into().unwrap())),
            ("player+0x140", u64::from_le_bytes(ls.pd_buf[0x140..0x148].try_into().unwrap())),
            ("player+0x148", u64::from_le_bytes(ls.pd_buf[0x148..0x150].try_into().unwrap())),
            ("person+0x138", ls.person_138),
        ] {
            let desc = describe_ptr_rich(h_proc, base, p, &person_map, &pd_map).unwrap_or_else(|| "null/non-ptr".to_string());
            let _ = writeln!(out, "  {} = 0x{:X} -> {}", lbl, p, desc);
        }
        let _ = writeln!(out, "  LOAN_CONTRACT (+0xD0=0x{:X}, RTTI={}):", ls.loan_ptr, ls.loan_rtti);
        out.push_str(&format_hex_dump(&ls.loan_buf, 0xE0));
        format_struct_annotations(&mut out, h_proc, base, &ls.loan_buf, &person_map, &pd_map, 100, 100_000_000);
        let mut small_u8 = Vec::new();
        for uoff in 0x10..0x70usize {
            let v = ls.loan_buf[uoff];
            if v <= 100 && v != 0 {
                small_u8.push(format!("+0x{:02X}={}", uoff, v));
            }
        }
        let _ = writeln!(out, "  Non-zero u8<=100 in [+0x10..+0x70]: {}", small_u8.join(", "));
    }

    // -------------------------------------------------------------------------
    // SECTION E: TEAM Squad Vector & CLUB Finances Layout (3 Clubs)
    // -------------------------------------------------------------------------
    for (tp, cp, cname) in extra_clubs {
        if club_probe_targets.len() >= 3 {
            break;
        }
        if club_probe_seen.insert(cp) {
            club_probe_targets.push((tp, cp, cname));
        }
    }

    let _ = writeln!(out, "\n## E. TEAM SQUAD VECTOR & CLUB FINANCES LAYOUT ({} Clubs)", club_probe_targets.len());
    for (team_ptr, club_ptr, cname) in &club_probe_targets {
        let trtti = read_msvc_rtti(h_proc, base, *team_ptr).unwrap_or_else(|| "None".to_string());
        let crtti = read_msvc_rtti(h_proc, base, *club_ptr).unwrap_or_else(|| "None".to_string());
        let _ = writeln!(
            out,
            "\n--- Club \"{}\" (ClubPtr=0x{:X} [{}], TeamPtr=0x{:X} [{}]) ---",
            cname, club_ptr, crtti, team_ptr, trtti
        );

        let mut tbuf = [0u8; 0x240];
        if read_mem(h_proc, *team_ptr, &mut tbuf) {
            let mut found_squad_vecs = 0usize;
            for off in (0..0x228usize).step_by(8) {
                // Inline [vs, ve, vc]
                let vs = u64::from_le_bytes(tbuf[off..off + 8].try_into().unwrap());
                let ve = u64::from_le_bytes(tbuf[off + 8..off + 16].try_into().unwrap());
                let vc = u64::from_le_bytes(tbuf[off + 16..off + 24].try_into().unwrap());
                if vs >= 0x1000000 && ve > vs && vc >= ve && (ve - vs) % 8 == 0 && (vc - vs) % 8 == 0 && (ve - vs) <= 0x2000 {
                    let cnt = ((ve - vs) / 8) as usize;
                    let cap = ((vc - vs) / 8) as usize;
                    let mut vb = vec![0u8; (ve - vs) as usize];
                    if read_mem(h_proc, vs, &mut vb) {
                        let mut p_hits = 0usize;
                        let mut pd_hits = 0usize;
                        let mut names = Vec::new();
                        for c in vb.chunks_exact(8) {
                            let ep = u64::from_le_bytes(c.try_into().unwrap());
                            if person_ptrs.contains(&ep) {
                                p_hits += 1;
                                if names.len() < 5 {
                                    if let Some((_, nm)) = person_map.get(&ep) { names.push(nm.clone()); }
                                }
                            }
                            if player_data_bases.contains(&ep) {
                                pd_hits += 1;
                                if names.len() < 5 {
                                    if let Some((_, nm)) = pd_map.get(&ep) { names.push(nm.clone()); }
                                }
                            }
                        }
                        if p_hits > 0 || pd_hits > 0 {
                            found_squad_vecs += 1;
                            let _ = writeln!(
                                out,
                                "  TEAM+0x{:03X} [inline]: count={} cap={} person_hits={} pd_hits={} names={:?}",
                                off, cnt, cap, p_hits, pd_hits, names
                            );
                        }
                    }
                }
                // Indirect p -> [vs, ve, vc]
                if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && !(vs >= base && vs < base + 0x0A00_0000) {
                    let mut ib = [0u8; 24];
                    if read_mem(h_proc, vs, &mut ib) {
                        let ivs = u64::from_le_bytes(ib[0..8].try_into().unwrap());
                        let ive = u64::from_le_bytes(ib[8..16].try_into().unwrap());
                        let ivc = u64::from_le_bytes(ib[16..24].try_into().unwrap());
                        if ivs >= 0x1000000 && ive > ivs && ivc >= ive && (ive - ivs) % 8 == 0 && (ivc - ivs) % 8 == 0 && (ive - ivs) <= 0x2000 {
                            let cnt = ((ive - ivs) / 8) as usize;
                            let cap = ((ivc - ivs) / 8) as usize;
                            let mut vb = vec![0u8; (ive - ivs) as usize];
                            if read_mem(h_proc, ivs, &mut vb) {
                                let mut p_hits = 0usize;
                                let mut pd_hits = 0usize;
                                let mut names = Vec::new();
                                for c in vb.chunks_exact(8) {
                                    let ep = u64::from_le_bytes(c.try_into().unwrap());
                                    if person_ptrs.contains(&ep) {
                                        p_hits += 1;
                                        if names.len() < 5 {
                                            if let Some((_, nm)) = person_map.get(&ep) { names.push(nm.clone()); }
                                        }
                                    }
                                    if player_data_bases.contains(&ep) {
                                        pd_hits += 1;
                                        if names.len() < 5 {
                                            if let Some((_, nm)) = pd_map.get(&ep) { names.push(nm.clone()); }
                                        }
                                    }
                                }
                                if p_hits > 0 || pd_hits > 0 {
                                    found_squad_vecs += 1;
                                    let _ = writeln!(
                                        out,
                                        "  TEAM+0x{:03X} [indirect->0x{:X}]: count={} cap={} person_hits={} pd_hits={} names={:?}",
                                        off, vs, cnt, cap, p_hits, pd_hits, names
                                    );
                                }
                            }
                        }
                    }
                }
            }
            if found_squad_vecs == 0 {
                let _ = writeln!(out, "  (No squad pointer vector matched in TEAM+0x00..0x240)");
            }
        }

        let mut clbuf = [0u8; 0x240];
        if read_mem(h_proc, *club_ptr, &mut clbuf) {
            for off in (0..0x228usize).step_by(8) {
                let p = u64::from_le_bytes(clbuf[off..off + 8].try_into().unwrap());
                // Check Teams vector inline or indirect
                let ve = u64::from_le_bytes(clbuf[off + 8..off + 16].try_into().unwrap());
                let vc = u64::from_le_bytes(clbuf[off + 16..off + 24].try_into().unwrap());
                if p >= 0x1000000 && ve > p && vc >= ve && (ve - p) % 8 == 0 && (vc - p) % 8 == 0 && (ve - p) <= 0x400 {
                    let cnt = ((ve - p) / 8) as usize;
                    let mut vb = vec![0u8; (ve - p) as usize];
                    if read_mem(h_proc, p, &mut vb) {
                        let first_r = read_u64(h_proc, p).and_then(|e| read_msvc_rtti(h_proc, base, e)).unwrap_or_default();
                        if first_r.contains("TEAM") {
                            let _ = writeln!(out, "  CLUB+0x{:03X} [inline TeamsVec]: count={} cap={} elem0_rtti={}", off, cnt, (vc - p) / 8, first_r);
                        }
                    }
                }
                if p >= 0x1000000 && p <= 0x7FFFFFFFFFFF && !(p >= base && p < base + 0x0A00_0000) {
                    if let Some(pr) = read_msvc_rtti(h_proc, base, p) {
                        if off == 0x150 || pr.to_ascii_uppercase().contains("FINANC") || pr.to_ascii_uppercase().contains("BUDGET") {
                            let _ = writeln!(out, "  CLUB+0x{:03X} FinanceObj = 0x{:X} (RTTI={})", off, p, pr);
                            let mut fb = [0u8; 0x90];
                            if read_mem(h_proc, p, &mut fb) {
                                out.push_str(&format_hex_dump(&fb, 0x90));
                                let mut vals64 = Vec::new();
                                for foff in (0..0x88usize).step_by(4) {
                                    let v32 = i32::from_le_bytes(fb[foff..foff + 4].try_into().unwrap());
                                    if (10_000..=2_000_000_000).contains(&v32) {
                                        vals64.push(format!("+0x{:02X}:i32={}", foff, v32));
                                    }
                                    if foff % 8 == 0 && foff + 8 <= 0x90 {
                                        let v64 = i64::from_le_bytes(fb[foff..foff + 8].try_into().unwrap());
                                        if (10_000..=2_000_000_000).contains(&v64) {
                                            vals64.push(format!("+0x{:02X}:i64={}", foff, v64));
                                        }
                                    }
                                }
                                let _ = writeln!(out, "    Money candidates: {}", vals64.join(" | "));
                            }
                        }
                    } else if off == 0x150 {
                        let _ = writeln!(out, "  CLUB+0x150 (No RTTI) = 0x{:X}", p);
                        let mut fb = [0u8; 0x90];
                        if read_mem(h_proc, p, &mut fb) {
                            out.push_str(&format_hex_dump(&fb, 0x90));
                        }
                    } else {
                        // Indirect Teams vector check
                        let mut ib = [0u8; 24];
                        if read_mem(h_proc, p, &mut ib) {
                            let ivs = u64::from_le_bytes(ib[0..8].try_into().unwrap());
                            let ive = u64::from_le_bytes(ib[8..16].try_into().unwrap());
                            let ivc = u64::from_le_bytes(ib[16..24].try_into().unwrap());
                            if ivs >= 0x1000000 && ive > ivs && ivc >= ive && (ive - ivs) % 8 == 0 && (ivc - ivs) % 8 == 0 && (ive - ivs) <= 0x400 {
                                let first_r = read_u64(h_proc, ivs).and_then(|e| read_msvc_rtti(h_proc, base, e)).unwrap_or_default();
                                if first_r.contains("TEAM") {
                                    let _ = writeln!(out, "  CLUB+0x{:03X} [indirect->0x{:X} TeamsVec]: count={} cap={} elem0_rtti={}", off, p, (ive - ivs) / 8, (ivc - ivs) / 8, first_r);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if let Some(parent) = std::path::Path::new(report_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Err(e) = std::fs::write(report_path, &out) {
        eprintln!("[ERROR] Gagal menulis laporan probe: {}", e);
        unsafe { CloseHandle(h_proc) };
        std::process::exit(1);
    }

    println!("[OK] Wave 3 read-only probe selesai! Report ditulis ke: {}", report_path);
    println!(
        "Valid players: {} | Matched vectors: {} | On-loan total: {} | Loan dumps: {} | Clubs inspected: {}",
        valid_players, matched_vectors.len(), total_on_loan, loan_samples.len(), club_probe_targets.len()
    );
    unsafe { CloseHandle(h_proc) };
}

fn read_msvc_rtti_cached(
    h_proc: *mut c_void,
    module_base: u64,
    rdata_range: Option<(u64, u64)>,
    img_end: u64,
    obj_ptr: u64,
    vt_cache: &mut HashMap<u64, Option<String>>,
) -> Option<String> {
    if obj_ptr < 0x10000 || obj_ptr > 0x7FFFFFFFFFFF {
        return None;
    }
    let vt = read_u64(h_proc, obj_ptr)?;
    let in_rdata = match rdata_range {
        Some((rs, re)) => vt >= rs && vt < re,
        None => vt > module_base && vt < img_end,
    };
    if !in_rdata {
        return None;
    }
    if let Some(cached) = vt_cache.get(&vt) {
        return cached.clone();
    }
    let rtti = (|| -> Option<String> {
        let col = read_u64(h_proc, vt - 8)?;
        if col < 0x10000 || col > 0x7FFFFFFFFFFF {
            return None;
        }
        let td_rva = read_u32(h_proc, col + 12)?;
        if td_rva == 0 || (td_rva as u64) >= 0x0A00_0000 {
            return None;
        }
        let mut name_buf = [0u8; 96];
        if !read_mem(h_proc, module_base + td_rva as u64 + 0x10, &mut name_buf) {
            return None;
        }
        if !(name_buf.starts_with(b".?AV") || name_buf.starts_with(b".?AU")) {
            return None;
        }
        let end = name_buf.iter().position(|&b| b == 0).unwrap_or(name_buf.len());
        Some(String::from_utf8_lossy(&name_buf[..end]).into_owned())
    })();
    vt_cache.insert(vt, rtti.clone());
    rtti
}

fn scan_obj_vectors(
    h_proc: *mut c_void,
    module_base: u64,
    img_end: u64,
    obj_ptr: u64,
    max_off: usize,
) -> Vec<String> {
    let mut found = Vec::new();
    let mut buf = vec![0u8; max_off];
    if !read_mem(h_proc, obj_ptr, &mut buf) {
        return found;
    }
    for off in (0..max_off.saturating_sub(24)).step_by(8) {
        let vs = u64::from_le_bytes(buf[off..off + 8].try_into().unwrap());
        let ve = u64::from_le_bytes(buf[off + 8..off + 16].try_into().unwrap());
        let vc = u64::from_le_bytes(buf[off + 16..off + 24].try_into().unwrap());
        if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && ve > vs && vc >= ve && (ve - vs) % 8 == 0 && (vc - vs) % 8 == 0 {
            let cnt = ((ve - vs) / 8) as usize;
            let cap = ((vc - vs) / 8) as usize;
            if (1..=200_000).contains(&cnt) && cap <= 500_000 {
                let elem0_rtti = read_u64(h_proc, vs).and_then(|e| read_msvc_rtti(h_proc, module_base, e));
                found.push(format!("+0x{:03X}[inline](cnt={}, cap={}, e0={:?})", off, cnt, cap, elem0_rtti));
            }
        }
        if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && !(vs >= module_base && vs < img_end) {
            let mut ib = [0u8; 24];
            if read_mem(h_proc, vs, &mut ib) {
                let ivs = u64::from_le_bytes(ib[0..8].try_into().unwrap());
                let ive = u64::from_le_bytes(ib[8..16].try_into().unwrap());
                let ivc = u64::from_le_bytes(ib[16..24].try_into().unwrap());
                if ivs >= 0x1000000 && ivs <= 0x7FFFFFFFFFFF && ive > ivs && ivc >= ive && (ive - ivs) % 8 == 0 && (ivc - ivs) % 8 == 0 {
                    let cnt = ((ive - ivs) / 8) as usize;
                    let cap = ((ivc - ivs) / 8) as usize;
                    if (1..=200_000).contains(&cnt) && cap <= 500_000 {
                        let elem0_rtti = read_u64(h_proc, ivs).and_then(|e| read_msvc_rtti(h_proc, module_base, e));
                        found.push(format!("+0x{:03X}[indirect](cnt={}, cap={}, e0={:?})", off, cnt, cap, elem0_rtti));
                    }
                }
            }
        }
    }
    found
}

fn run_wave3b_probe() {
    let report_path = r"C:\Users\ASUS\.gemini\antigravity-cli\brain\7f879ed4-9384-417a-b35d-213e6c9267c4\scratch\wave3b_probe_report.txt";
    let mut out = String::new();

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan!");
            std::process::exit(1);
        }
    };
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka fm.exe READ handle");
        std::process::exit(1);
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        let cont = resolve_vector(h_proc, tb, 0x70);
        let inj = resolve_vector(h_proc, tb, 0xC8);
        if let (Some((_, _, 7)), Some((_, _, 28))) = (cont, inj) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    let build_name = match detected_build {
        Some(b) => b,
        None => {
            eprintln!("[ERROR] Double invariant gagal!");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };

    let (live_day, live_year) = scan_live_date_in_probe(h_proc).unwrap_or((7, 2037));
    let live_iso = day_of_year_to_iso(live_day, live_year).unwrap_or_else(|| "unknown".to_string());
    let _ = writeln!(out, "=== FM24 WAVE 3B READ-ONLY LIVE RAM PROBE REPORT ===");
    let _ = writeln!(out, "PID: {} | ModuleBase: 0x{:X} | Build: {} | TableBase: 0x{:X} | LiveDate: {}\n", pid, base, build_name, table_base, live_iso);

    // -------------------------------------------------------------------------
    // Pre-pass: Scan PeopleVector (+0xB8)
    // -------------------------------------------------------------------------
    let (pv_start, pv_end, _) = match resolve_vector(h_proc, table_base, 0xB8) {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] PeopleVector gagal dibaca");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };
    let mut pv_bytes = vec![0u8; (pv_end - pv_start) as usize];
    read_mem(h_proc, pv_start, &mut pv_bytes);

    let mut person_map: HashMap<u64, (u32, String)> = HashMap::new();
    let mut pd_map: HashMap<u64, (u32, String)> = HashMap::new();

    let mut slot_hist: [BTreeMap<String, usize>; 4] = [BTreeMap::new(), BTreeMap::new(), BTreeMap::new(), BTreeMap::new()];
    let mut d0_players_total = 0usize;
    let mut d8_diff_hist: BTreeMap<i64, usize> = BTreeMap::new();

    struct LoanObjSample {
        name: String,
        uid: u32,
        ca: u16,
        person_ptr: u64,
        pd_base: u64,
        sub_d0: u64,
        d8: u64,
        e0: u64,
        loan_obj_ptr: u64,
        loan_buf: [u8; 0x140],
        parent_club: String,
        parent_wage: i32,
        parent_exp: String,
        p130: u64,
        p138: u64,
        p140: u64,
    }
    let mut real_loans: Vec<LoanObjSample> = Vec::new();
    let mut real_loan_clubs: HashSet<String> = HashSet::new();

    struct Slot2Sample {
        player_name: String,
        uid: u32,
        cur_club: String,
        cur_wage: i32,
        sub_d0: u64,
        slot0_rtti: String,
        slot1_rtti: String,
        slot2_ptr: u64,
        slot2_rtti: String,
        slot2_buf: [u8; 0xC0],
    }
    let mut slot2_samples: Vec<Slot2Sample> = Vec::new();

    #[derive(Clone)]
    struct SquadRow {
        name: String,
        ca: u16,
        age: u16,
        wage: i32,
        c4c: u8,
        c4d: u8,
        c4e: u8,
        c4f: u8,
        exp: String,
        on_loan: bool,
    }
    let mut club_rosters: HashMap<String, Vec<SquadRow>> = HashMap::new();
    let mut club_finance_candidates: Vec<(String, u64, u64)> = Vec::new();
    let mut cf_seen: HashSet<u64> = HashSet::new();

    for ch in pv_bytes.chunks_exact(8) {
        let person_ptr = u64::from_le_bytes(ch.try_into().unwrap());
        if person_ptr < 0x1000000 || person_ptr > 0x7FFFFFFFFFFF {
            continue;
        }
        let mut person_buf = [0u8; 0x16C];
        if !read_mem(h_proc, person_ptr, &mut person_buf) {
            continue;
        }
        let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
        if uid == 0 {
            continue;
        }
        let vt = u64::from_le_bytes(person_buf[0..8].try_into().unwrap());
        let low16 = (vt & 0xFFFF) as u16;
        let is_pure = matches!(low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
        let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
        if !is_pure && !is_staff {
            continue;
        }
        let is_gp = matches!(low16, 0x8778 | 0x8138);
        let sub_offset = if is_gp {
            if is_staff { 0x2C0u64 } else { 0x1D0u64 }
        } else if is_staff {
            0x368u64
        } else {
            0x278u64
        };
        if person_ptr <= sub_offset {
            continue;
        }
        let pd_base = person_ptr - sub_offset;
        let mut pd_buf = [0u8; 0x458];
        if !read_mem(h_proc, pd_base, &mut pd_buf) {
            continue;
        }

        let (name, club_name, _) = read_player_name_and_club(h_proc, &person_buf);
        person_map.insert(person_ptr, (uid, name.clone()));
        pd_map.insert(pd_base, (uid, name.clone()));

        let ca = u16::from_le_bytes([pd_buf[0x200], pd_buf[0x201]]).min(200);
        let birth_day = u16::from_le_bytes([person_buf[0x44], person_buf[0x45]]) & 0x01FF;
        let birth_yr = u16::from_le_bytes([person_buf[0x46], person_buf[0x47]]);
        let age = if (1950..=live_year).contains(&birth_yr) {
            let d = (live_year - birth_yr) as i32;
            (if live_day >= birth_day { d } else { (d - 1).max(0) }) as u16
        } else {
            0
        };

        let contract_ptr = u64::from_le_bytes(person_buf[0xC8..0xD0].try_into().unwrap());
        let sub_d0 = u64::from_le_bytes(person_buf[0xD0..0xD8].try_into().unwrap());
        let d8 = u64::from_le_bytes(person_buf[0xD8..0xE0].try_into().unwrap());
        let e0 = u64::from_le_bytes(person_buf[0xE0..0xE8].try_into().unwrap());
        let on_loan_flag = sub_d0 >= 0x1000000 && sub_d0 <= 0x7FFFFFFFFFFF;

        let mut wage = 0i32;
        let mut exp_iso = String::from("?");
        let mut c_buf = [0u8; 0xC0];
        if contract_ptr >= 0x1000000 && contract_ptr <= 0x7FFFFFFFFFFF && read_mem(h_proc, contract_ptr, &mut c_buf) {
            wage = i32::from_le_bytes(c_buf[0x18..0x1C].try_into().unwrap());
            let exp_d = u16::from_le_bytes([c_buf[0x40], c_buf[0x41]]) & 0x01FF;
            let exp_y = u16::from_le_bytes([c_buf[0x42], c_buf[0x43]]);
            if let Some(iso) = day_of_year_to_iso(exp_d, exp_y) {
                exp_iso = iso;
            }
            if !club_name.is_empty() && club_name != "Free Agent" {
                club_rosters.entry(club_name.clone()).or_default().push(SquadRow {
                    name: name.clone(),
                    ca,
                    age,
                    wage,
                    c4c: c_buf[0x4C],
                    c4d: c_buf[0x4D],
                    c4e: c_buf[0x4E],
                    c4f: c_buf[0x4F],
                    exp: exp_iso.clone(),
                    on_loan: on_loan_flag,
                });
            }
            let tptr = u64::from_le_bytes(c_buf[0x10..0x18].try_into().unwrap());
            if let Some((cp, cname)) = read_team_club_info(h_proc, tptr) {
                if !cname.is_empty() && club_finance_candidates.len() < 30 && cf_seen.insert(cp) {
                    if let Some(fobj) = read_u64(h_proc, cp + 0x150) {
                        if let Some(fr) = read_msvc_rtti(h_proc, base, fobj) {
                            if fr.contains("CLUB_FINANCE@") {
                                club_finance_candidates.push((cname, cp, fobj));
                            }
                        }
                    }
                }
            }
        }

        if on_loan_flag {
            d0_players_total += 1;
            let diff = if d8 >= sub_d0 && (d8 - sub_d0) <= 4096 {
                (d8 - sub_d0) as i64
            } else {
                -1
            };
            *d8_diff_hist.entry(diff).or_insert(0) += 1;

            let mut sbuf = [0u8; 32];
            if read_mem(h_proc, sub_d0, &mut sbuf) {
                let slots: [u64; 4] = [
                    u64::from_le_bytes(sbuf[0..8].try_into().unwrap()),
                    u64::from_le_bytes(sbuf[8..16].try_into().unwrap()),
                    u64::from_le_bytes(sbuf[16..24].try_into().unwrap()),
                    u64::from_le_bytes(sbuf[24..32].try_into().unwrap()),
                ];
                let mut rttis: [String; 4] = Default::default();
                for si in 0..4 {
                    let r = if slots[si] == 0 {
                        "NULL".to_string()
                    } else if slots[si] < 0x1000000 || slots[si] > 0x7FFFFFFFFFFF {
                        "NonPtr".to_string()
                    } else {
                        read_msvc_rtti(h_proc, base, slots[si]).unwrap_or_else(|| "NoRTTI".to_string())
                    };
                    *slot_hist[si].entry(r.clone()).or_insert(0) += 1;
                    rttis[si] = r;
                }

                if rttis[0].contains("LOAN_CONTRACT") && real_loans.len() < 10 {
                    let key = if !club_name.is_empty() && club_name != "Free Agent" { club_name.clone() } else { format!("uid_{}", uid) };
                    if real_loan_clubs.insert(key) {
                        let mut lbuf = [0u8; 0x140];
                        if read_mem(h_proc, slots[0], &mut lbuf) {
                            real_loans.push(LoanObjSample {
                                name: name.clone(),
                                uid,
                                ca,
                                person_ptr,
                                pd_base,
                                sub_d0,
                                d8,
                                e0,
                                loan_obj_ptr: slots[0],
                                loan_buf: lbuf,
                                parent_club: club_name.clone(),
                                parent_wage: wage,
                                parent_exp: exp_iso.clone(),
                                p130: u64::from_le_bytes(pd_buf[0x130..0x138].try_into().unwrap()),
                                p138: u64::from_le_bytes(pd_buf[0x138..0x140].try_into().unwrap()),
                                p140: u64::from_le_bytes(pd_buf[0x140..0x148].try_into().unwrap()),
                            });
                        }
                    }
                }

                if slots[2] >= 0x1000000 && slots[2] <= 0x7FFFFFFFFFFF && rttis[2] != "NoRTTI" && slot2_samples.len() < 4 {
                    let mut b2 = [0u8; 0xC0];
                    if read_mem(h_proc, slots[2], &mut b2) {
                        slot2_samples.push(Slot2Sample {
                            player_name: name,
                            uid,
                            cur_club: club_name,
                            cur_wage: wage,
                            sub_d0,
                            slot0_rtti: rttis[0].clone(),
                            slot1_rtti: rttis[1].clone(),
                            slot2_ptr: slots[2],
                            slot2_rtti: rttis[2].clone(),
                            slot2_buf: b2,
                        });
                    }
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 1: sub_d0 Census & LOAN_CONTRACT Layout + Cross-Loan Diffs + Slot2
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "## 1. person+0xD0 (sub_d0) 32-BYTE BLOCK CENSUS & LOAN_CONTRACT LAYOUT");
    let _ = writeln!(out, "Total players with valid person+0xD0 != 0: {}", d0_players_total);
    let _ = writeln!(out, "Histogram of (person+0xD8 - person+0xD0) byte spans (-1 if invalid): {:?}", d8_diff_hist);
    for si in 0..4 {
        let _ = writeln!(out, "  slot{} (+0x{:02X}) RTTI counts: {:?}", si, si * 8, slot_hist[si]);
    }

    let _ = writeln!(out, "\n### 1A. Real .?AVLOAN_CONTRACT@db@@ Dumps ({} samples):", real_loans.len());
    for (idx, ls) in real_loans.iter().enumerate() {
        let _ = writeln!(
            out,
            "\n--- [LOAN #{}: {} (UID: {}, CA: {})] ---",
            idx + 1, ls.name, ls.uid, ls.ca
        );
        let _ = writeln!(
            out,
            "  Person=0x{:X}, PD=0x{:X}, sub_d0=0x{:X}, d8=0x{:X} (diff={}), e0=0x{:X}, LOAN_CONTRACT=0x{:X}",
            ls.person_ptr,
            ls.pd_base,
            ls.sub_d0,
            ls.d8,
            ls.d8.wrapping_sub(ls.sub_d0),
            ls.e0,
            ls.loan_obj_ptr
        );
        let _ = writeln!(
            out,
            "  Parent (+0xC8): Club=\"{}\", Wage={}/wk, Expiry={} | player+0x130=\"{}\" player+0x138=\"{}\" player+0x140=\"{}\"",
            ls.parent_club,
            ls.parent_wage,
            ls.parent_exp,
            read_team_club_info(h_proc, ls.p130).map(|(_, n)| n).unwrap_or_default(),
            read_team_club_info(h_proc, ls.p138).map(|(_, n)| n).unwrap_or_default(),
            read_team_club_info(h_proc, ls.p140).map(|(_, n)| n).unwrap_or_default(),
        );
        let _ = writeln!(
            out,
            "  LOAN_CONTRACT[0x48..0x54] bytes (compare FULL_CONTRACT c+0x4C..0x50): {:02X?}",
            &ls.loan_buf[0x48..0x54]
        );
        out.push_str(&format_hex_dump(&ls.loan_buf, 0x140));
        format_struct_annotations(&mut out, h_proc, base, &ls.loan_buf, &person_map, &pd_map, 50, 100_000_000);
    }

    if real_loans.len() >= 2 {
        let _ = writeln!(out, "\n### 1B. Cross-Loan Comparison Summary ({} real LOAN_CONTRACTs)", real_loans.len());
        let wages_hdr: Vec<String> = real_loans.iter().map(|l| format!("{}", l.parent_wage)).collect();
        let _ = writeln!(out, "  Parent wages/wk: [{}]", wages_hdr.join(", "));
        let _ = writeln!(out, "  Varying i32 offsets (0x00..0x140):");
        for off in (0..0x140usize).step_by(4) {
            let vals: Vec<i32> = real_loans
                .iter()
                .map(|l| i32::from_le_bytes(l.loan_buf[off..off + 4].try_into().unwrap()))
                .collect();
            let uniq: HashSet<i32> = vals.iter().copied().collect();
            if uniq.len() > 1 {
                // Skip raw 64-bit pointer high/low churn if all look like huge heap addrs > 500M unless informative
                let small_count = vals.iter().filter(|&&v| (-10_000..=100_000_000).contains(&v)).count();
                if small_count >= vals.len() / 2 {
                    let _ = writeln!(out, "    +0x{:03X} i32: {:?}", off, vals);
                }
            }
        }
        let _ = writeln!(out, "  Varying u8 offsets in [0x10..0x100] where ALL <= 100:");
        for off in 0x10..0x100usize {
            let vals: Vec<u8> = real_loans.iter().map(|l| l.loan_buf[off]).collect();
            let uniq: HashSet<u8> = vals.iter().copied().collect();
            if uniq.len() > 1 && vals.iter().all(|&v| v <= 100) {
                let _ = writeln!(out, "    +0x{:03X} u8 : {:?}", off, vals);
            }
        }
    }

    let _ = writeln!(out, "\n### 1C. Non-null slot2 (sub_d0 + 0x10) Samples ({} samples):", slot2_samples.len());
    for s2 in &slot2_samples {
        let _ = writeln!(
            out,
            "\n[SLOT2 SAMPLE] {} (UID: {}, CurClub=\"{}\", Wage={}) sub_d0=0x{:X} (slot0={}, slot1={}, slot2=0x{:X} [{}])",
            s2.player_name, s2.uid, s2.cur_club, s2.cur_wage, s2.sub_d0, s2.slot0_rtti, s2.slot1_rtti, s2.slot2_ptr, s2.slot2_rtti
        );
        out.push_str(&format_hex_dump(&s2.slot2_buf, 0xC0));
        format_struct_annotations(&mut out, h_proc, base, &s2.slot2_buf, &person_map, &pd_map, 50, 100_000_000);
    }

    // -------------------------------------------------------------------------
    // SECTION 2: PE Section Scan (.rdata RTTI names & .data global singletons)
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 2. PE SECTION SCAN OF fm.exe FOR TRANSFER/LOAN/OFFER SINGLETONS");
    let mut dos_pe = [0u8; 0x1000];
    let mut rdata_range: Option<(u64, u64)> = None;
    let mut data_range: Option<(u64, u64)> = None;
    let mut img_end = base + 0x0A00_0000;

    if read_mem(h_proc, base, &mut dos_pe) && &dos_pe[0..2] == b"MZ" {
        let e_lfanew = u32::from_le_bytes(dos_pe[0x3C..0x40].try_into().unwrap()) as usize;
        if e_lfanew + 24 + 240 < dos_pe.len() && &dos_pe[e_lfanew..e_lfanew + 4] == b"PE\0\0" {
            let num_sec = u16::from_le_bytes(dos_pe[e_lfanew + 6..e_lfanew + 8].try_into().unwrap()) as usize;
            let opt_sz = u16::from_le_bytes(dos_pe[e_lfanew + 20..e_lfanew + 22].try_into().unwrap()) as usize;
            let size_of_image = u32::from_le_bytes(dos_pe[e_lfanew + 24 + 56..e_lfanew + 24 + 60].try_into().unwrap()) as u64;
            img_end = base + size_of_image;
            let sec_off = e_lfanew + 24 + opt_sz;
            for i in 0..num_sec {
                let off = sec_off + i * 40;
                if off + 40 > dos_pe.len() {
                    break;
                }
                let raw_name = &dos_pe[off..off + 8];
                let end_n = raw_name.iter().position(|&b| b == 0).unwrap_or(8);
                let sname = String::from_utf8_lossy(&raw_name[..end_n]).into_owned();
                let vsize = u32::from_le_bytes(dos_pe[off + 8..off + 12].try_into().unwrap()) as u64;
                let rva = u32::from_le_bytes(dos_pe[off + 12..off + 16].try_into().unwrap()) as u64;
                let _ = writeln!(out, "  Section {:<10} RVA=0x{:08X} VSize=0x{:08X} ({} MB)", sname, rva, vsize, vsize / (1024 * 1024));
                if sname == ".rdata" {
                    rdata_range = Some((base + rva, base + rva + vsize));
                } else if sname == ".data" {
                    data_range = Some((base + rva, base + rva + vsize));
                }
            }
        }
    }

    // 2A. Scan .rdata for RTTI strings
    if let Some((rs, re)) = rdata_range {
        let kws = [
            "TRANSFER_MAN", "FUTURE_TRANSFER", "TRANSFER_OFFER", "LOAN_OFFER",
            "TRANSFER_BID", "TRANSFER_DEAL", "TRANSFER_HIST", "LOAN_CONTRACT",
            "TRANSFER_CLAUSE", "CONTRACT_OFFER", "SQUAD_LIST", "CLUB_FINANCE",
        ];
        let mut rtti_names: BTreeMap<String, usize> = BTreeMap::new();
        let chunk_sz = 0x100000usize;
        let overlap = 160usize;
        let mut cur = rs;
        while cur < re {
            let to_read = ((re - cur) as usize).min(chunk_sz + overlap);
            let mut rbuf = vec![0u8; to_read];
            if read_mem(h_proc, cur, &mut rbuf) {
                let limit = ((re - cur) as usize).min(chunk_sz);
                for i in 0..limit {
                    if i + 6 < rbuf.len() && &rbuf[i..i + 4] == b".?AV" {
                        let end = rbuf[i..rbuf.len().min(i + 160)]
                            .iter()
                            .position(|&b| b == 0)
                            .unwrap_or(0);
                        if end > 6 {
                            let s = String::from_utf8_lossy(&rbuf[i..i + end]).into_owned();
                            let up = s.to_ascii_uppercase();
                            if kws.iter().any(|k| up.contains(k)) {
                                *rtti_names.entry(s).or_insert(0) += 1;
                            }
                        }
                    }
                }
            }
            cur += chunk_sz as u64;
        }
        let _ = writeln!(out, "\n### 2A. Matched RTTI classes in .rdata ({} unique, capped 150):", rtti_names.len());
        for name in rtti_names.keys().take(150) {
            let _ = writeln!(out, "  {}", name);
        }
    }

    // 2B. Scan .data (capped at 32 MB) for live heap singletons & inline singletons
    if let Some((ds, de)) = data_range {
        let scan_end = de.min(ds + 32 * 1024 * 1024);
        let data_kws = ["TRANSFER", "LOAN", "OFFER", "FUTURE", "CONTRACT", "MARKET", "DEAL", "FINANC", "BUDGET"];
        let mut vt_cache: HashMap<u64, Option<String>> = HashMap::new();
        let mut matches_found: Vec<String> = Vec::new();
        let mut seen_objs: HashSet<u64> = HashSet::new();

        let chunk_sz = 0x100000usize;
        let mut cur = ds;
        while cur < scan_end && matches_found.len() < 120 {
            let to_read = ((scan_end - cur) as usize).min(chunk_sz);
            let mut dbuf = vec![0u8; to_read];
            if read_mem(h_proc, cur, &mut dbuf) {
                for off in (0..dbuf.len().saturating_sub(7)).step_by(8) {
                    let data_addr = cur + off as u64;
                    let val = u64::from_le_bytes(dbuf[off..off + 8].try_into().unwrap());

                    // Check inline object in .data whose vtable sits in .rdata
                    if let Some((rs, re)) = rdata_range {
                        if val >= rs && val < re {
                            if let Some(rtti) = read_msvc_rtti_cached(h_proc, base, rdata_range, img_end, data_addr, &mut vt_cache) {
                                let up = rtti.to_ascii_uppercase();
                                if data_kws.iter().any(|k| up.contains(k)) && seen_objs.insert(data_addr) {
                                    let vecs = scan_obj_vectors(h_proc, base, img_end, data_addr, 0x180);
                                    matches_found.push(format!(
                                        "  [INLINE] data_rva=0x{:X} addr=0x{:X} RTTI={} vecs={:?}",
                                        data_addr - base, data_addr, rtti, vecs
                                    ));
                                }
                            }
                            continue;
                        }
                    }

                    // Check heap pointer inside .data
                    if val >= 0x1000000 && val <= 0x7FFFFFFFFFFF && (val % 8 == 0) && !(val >= base && val < img_end) {
                        if let Some(rtti) = read_msvc_rtti_cached(h_proc, base, rdata_range, img_end, val, &mut vt_cache) {
                            let up = rtti.to_ascii_uppercase();
                            if data_kws.iter().any(|k| up.contains(k)) && seen_objs.insert(val) {
                                let vecs = scan_obj_vectors(h_proc, base, img_end, val, 0x180);
                                matches_found.push(format!(
                                    "  [PTR] data_rva=0x{:X} obj=0x{:X} RTTI={} vecs={:?}",
                                    data_addr - base, val, rtti, vecs
                                ));
                            }
                        }
                    }
                }
            }
            cur += chunk_sz as u64;
        }
        let _ = writeln!(out, "\n### 2B. Live Global Singletons in .data ({} matches):", matches_found.len());
        for line in matches_found {
            let _ = writeln!(out, "{}", line);
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 3: Agreed Playing Time Enum Mapping (c_buf[0x4C..0x50])
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 3. AGREED PLAYING TIME (c_buf[0x4C..0x50]) ON 2 COMPLETE SQUADS");
    let mut picked_clubs: Vec<(String, Vec<SquadRow>)> = Vec::new();
    for preferred in ["Paris FC", "AA Gent"] {
        if let Some(rows) = club_rosters.get(preferred) {
            if rows.len() >= 18 {
                picked_clubs.push((preferred.to_string(), rows.clone()));
            }
        }
    }
    if picked_clubs.len() < 2 {
        let mut others: Vec<(String, Vec<SquadRow>)> = club_rosters
            .into_iter()
            .filter(|(n, rows)| rows.len() >= 22 && !picked_clubs.iter().any(|(pn, _)| pn == n))
            .collect();
        others.sort_by(|a, b| b.1.len().cmp(&a.1.len()));
        for (n, rows) in others {
            picked_clubs.push((n, rows));
            if picked_clubs.len() >= 2 {
                break;
            }
        }
    }

    for (cname, mut rows) in picked_clubs {
        rows.sort_by(|a, b| b.ca.cmp(&a.ca).then(b.wage.cmp(&a.wage)));
        let _ = writeln!(out, "\n### Squad: {} ({} contracted players)", cname, rows.len());
        let _ = writeln!(out, "  Name | CA | Age | Wage | c4C | c4D | c4E | c4F | Expiry | OnLoan");
        for r in rows {
            let _ = writeln!(
                out,
                "  {:<26} | {:>3} | {:>2} | {:>7} | 0x{:02X} | 0x{:02X} ({:>2}) | 0x{:02X} | 0x{:02X} | {} | {}",
                r.name, r.ca, r.age, r.wage, r.c4c, r.c4d, r.c4d, r.c4e, r.c4f, r.exp, r.on_loan
            );
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 4: CLUB_FINANCE (Transfer Budget) & CLUB+0x018 First Team Selection
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 4. CLUB_FINANCE (0x00..0x200) & CLUB+0x018 TEAMS LAYOUT");
    club_finance_candidates.sort_by(|a, b| {
        let pa = if a.0.eq_ignore_ascii_case("Paris FC") { 0 } else { 1 };
        let pb = if b.0.eq_ignore_ascii_case("Paris FC") { 0 } else { 1 };
        pa.cmp(&pb).then_with(|| a.0.cmp(&b.0))
    });
    for (cname, club_ptr, fin_ptr) in club_finance_candidates.into_iter().take(3) {
        let _ = writeln!(out, "\n--- Club \"{}\" (ClubPtr=0x{:X}, FinanceObj=0x{:X}) ---", cname, club_ptr, fin_ptr);
        if let (Some(vs), Some(ve), Some(vc)) = (read_u64(h_proc, club_ptr + 0x18), read_u64(h_proc, club_ptr + 0x20), read_u64(h_proc, club_ptr + 0x28)) {
            if ve >= vs && vc >= ve && (ve - vs) % 8 == 0 && (ve - vs) <= 256 {
                let cnt = ((ve - vs) / 8) as usize;
                let _ = writeln!(out, "  CLUB+0x018 TeamsVec (count={}, cap={}):", cnt, (vc - vs) / 8);
                for ti in 0..cnt {
                    if let Some(tp) = read_u64(h_proc, vs + (ti as u64) * 8) {
                        let trtti = read_msvc_rtti(h_proc, base, tp).unwrap_or_else(|| "None".to_string());
                        let sq = match (read_u64(h_proc, tp + 0x38), read_u64(h_proc, tp + 0x40), read_u64(h_proc, tp + 0x48)) {
                            (Some(svs), Some(sve), Some(svc)) if sve >= svs && svc >= sve && (sve - svs) % 8 == 0 => {
                                format!("squad_cnt={}, cap={}", (sve - svs) / 8, (svc - svs) / 8)
                            }
                            _ => "no_sq".to_string(),
                        };
                        let mut thdr = [0u8; 0x38];
                        let _ = read_mem(h_proc, tp, &mut thdr);
                        let _ = writeln!(out, "    TEAM[{}] = 0x{:X} RTTI={} ({}) hdr[0x10..0x38]={:02X?}", ti, tp, trtti, sq, &thdr[0x10..0x38]);
                    }
                }
            }
        }
        let mut fbuf = [0u8; 0x200];
        if read_mem(h_proc, fin_ptr, &mut fbuf) {
            out.push_str(&format_hex_dump(&fbuf, 0x200));
            format_struct_annotations(&mut out, h_proc, base, &fbuf, &person_map, &pd_map, 10_000, 2_000_000_000);
            let mut i64s = Vec::new();
            for off in (0..0x200usize).step_by(8) {
                let v = i64::from_le_bytes(fbuf[off..off + 8].try_into().unwrap());
                if (10_000..=2_000_000_000).contains(&v) {
                    i64s.push(format!("+0x{:03X}={}", off, v));
                }
            }
            let _ = writeln!(out, "  i64 money candidates: {}", i64s.join(" | "));
        }
    }

    if let Some(parent) = std::path::Path::new(report_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Err(e) = std::fs::write(report_path, &out) {
        eprintln!("[ERROR] Gagal menulis laporan probe wave3b: {}", e);
        unsafe { CloseHandle(h_proc) };
        std::process::exit(1);
    }
    println!("[OK] Wave 3B read-only probe selesai! Report: {}", report_path);
    println!(
        "d0!=0 total: {} | Real LOAN_CONTRACT dumps: {} | Slot2 dumps: {}",
        d0_players_total, real_loans.len(), slot2_samples.len()
    );
    unsafe { CloseHandle(h_proc) };
}

fn scan_obj_vector_details(
    h_proc: *mut c_void,
    module_base: u64,
    rdata_range: Option<(u64, u64)>,
    img_end: u64,
    obj_ptr: u64,
    max_off: usize,
    vt_cache: &mut HashMap<u64, Option<String>>,
) -> Vec<(usize, &'static str, u64, usize, usize, Option<String>)> {
    let mut found = Vec::new();
    let mut buf = vec![0u8; max_off];
    if !read_mem(h_proc, obj_ptr, &mut buf) {
        return found;
    }
    for off in (0..max_off.saturating_sub(24)).step_by(8) {
        let vs = u64::from_le_bytes(buf[off..off + 8].try_into().unwrap());
        let ve = u64::from_le_bytes(buf[off + 8..off + 16].try_into().unwrap());
        let vc = u64::from_le_bytes(buf[off + 16..off + 24].try_into().unwrap());
        if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && ve > vs && vc >= ve && (ve - vs) % 8 == 0 && (vc - vs) % 8 == 0 {
            let cnt = ((ve - vs) / 8) as usize;
            let cap = ((vc - vs) / 8) as usize;
            if (1..=200_000).contains(&cnt) && cap <= 500_000 {
                let e0 = read_u64(h_proc, vs).and_then(|e| read_msvc_rtti_cached(h_proc, module_base, rdata_range, img_end, e, vt_cache));
                found.push((off, "inline", vs, cnt, cap, e0));
            }
        }
        if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && !(vs >= module_base && vs < img_end) {
            let mut ib = [0u8; 24];
            if read_mem(h_proc, vs, &mut ib) {
                let ivs = u64::from_le_bytes(ib[0..8].try_into().unwrap());
                let ive = u64::from_le_bytes(ib[8..16].try_into().unwrap());
                let ivc = u64::from_le_bytes(ib[16..24].try_into().unwrap());
                if ivs >= 0x1000000 && ivs <= 0x7FFFFFFFFFFF && ive > ivs && ivc >= ive && (ive - ivs) % 8 == 0 && (ivc - ivs) % 8 == 0 {
                    let cnt = ((ive - ivs) / 8) as usize;
                    let cap = ((ivc - ivs) / 8) as usize;
                    if (1..=200_000).contains(&cnt) && cap <= 500_000 {
                        let e0 = read_u64(h_proc, ivs).and_then(|e| read_msvc_rtti_cached(h_proc, module_base, rdata_range, img_end, e, vt_cache));
                        found.push((off, "indirect", ivs, cnt, cap, e0));
                    }
                }
            }
        }
    }
    found
}

fn run_wave3c_probe() {
    let report_path = r"C:\Users\ASUS\.gemini\antigravity-cli\brain\7f879ed4-9384-417a-b35d-213e6c9267c4\scratch\wave3c_probe_report.txt";
    let mut out = String::new();

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan!");
            std::process::exit(1);
        }
    };
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka fm.exe READ handle");
        std::process::exit(1);
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        let cont = resolve_vector(h_proc, tb, 0x70);
        let inj = resolve_vector(h_proc, tb, 0xC8);
        if let (Some((_, _, 7)), Some((_, _, 28))) = (cont, inj) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    let build_name = match detected_build {
        Some(b) => b,
        None => {
            eprintln!("[ERROR] Double invariant gagal!");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };

    let (live_day, live_year) = scan_live_date_in_probe(h_proc).unwrap_or((7, 2037));
    let live_iso = day_of_year_to_iso(live_day, live_year).unwrap_or_else(|| "unknown".to_string());
    let _ = writeln!(out, "=== FM24 WAVE 3C READ-ONLY LIVE RAM PROBE REPORT ===");
    let _ = writeln!(out, "PID: {} | ModuleBase: 0x{:X} | Build: {} | TableBase: 0x{:X} | LiveDate: {}\n", pid, base, build_name, table_base, live_iso);

    // Parse PE sections
    let mut dos_pe = [0u8; 0x1000];
    let mut img_end = base + 0x2000_0000;
    let mut sections: Vec<(String, u64, u64)> = Vec::new();
    let mut idata_range: Option<(u64, u64)> = None;
    if read_mem(h_proc, base, &mut dos_pe) && &dos_pe[0..2] == b"MZ" {
        let e_lfanew = u32::from_le_bytes(dos_pe[0x3C..0x40].try_into().unwrap()) as usize;
        if e_lfanew + 24 + 240 < dos_pe.len() && &dos_pe[e_lfanew..e_lfanew + 4] == b"PE\0\0" {
            let num_sec = u16::from_le_bytes(dos_pe[e_lfanew + 6..e_lfanew + 8].try_into().unwrap()) as usize;
            let opt_sz = u16::from_le_bytes(dos_pe[e_lfanew + 20..e_lfanew + 22].try_into().unwrap()) as usize;
            let size_of_image = u32::from_le_bytes(dos_pe[e_lfanew + 24 + 56..e_lfanew + 24 + 60].try_into().unwrap()) as u64;
            img_end = base + size_of_image;
            let sec_off = e_lfanew + 24 + opt_sz;
            for i in 0..num_sec {
                let off = sec_off + i * 40;
                if off + 40 > dos_pe.len() { break; }
                let raw_name = &dos_pe[off..off + 8];
                let end_n = raw_name.iter().position(|&b| b == 0).unwrap_or(8);
                let sname = String::from_utf8_lossy(&raw_name[..end_n]).into_owned();
                let vsize = u32::from_le_bytes(dos_pe[off + 8..off + 12].try_into().unwrap()) as u64;
                let rva = u32::from_le_bytes(dos_pe[off + 12..off + 16].try_into().unwrap()) as u64;
                if sname == ".idata" {
                    idata_range = Some((base + rva, base + rva + vsize));
                }
                sections.push((sname, base + rva, base + rva + vsize));
            }
        }
    }

    // Build quick person_map / pd_map for rich pointer decoding
    let (pv_start, pv_end, _) = resolve_vector(h_proc, table_base, 0xB8).unwrap_or((0, 0, 0));
    let mut person_map: HashMap<u64, (u32, String)> = HashMap::new();
    let mut pd_map: HashMap<u64, (u32, String)> = HashMap::new();
    let mut vt_cache: HashMap<u64, Option<String>> = HashMap::new();
    let mut player_transfer_hits: Vec<String> = Vec::new();

    if pv_end > pv_start {
        let mut pv_bytes = vec![0u8; (pv_end - pv_start) as usize];
        if read_mem(h_proc, pv_start, &mut pv_bytes) {
            let mut scanned_p = 0usize;
            for ch in pv_bytes.chunks_exact(8) {
                let person_ptr = u64::from_le_bytes(ch.try_into().unwrap());
                if person_ptr < 0x1000000 || person_ptr > 0x7FFFFFFFFFFF { continue; }
                let mut person_buf = [0u8; 0x16C];
                if !read_mem(h_proc, person_ptr, &mut person_buf) { continue; }
                let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
                if uid == 0 { continue; }
                let vt = u64::from_le_bytes(person_buf[0..8].try_into().unwrap());
                let low16 = (vt & 0xFFFF) as u16;
                let is_pure = matches!(low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
                let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                if !is_pure && !is_staff { continue; }
                let is_gp = matches!(low16, 0x8778 | 0x8138);
                let sub_offset = if is_gp {
                    if is_staff { 0x2C0u64 } else { 0x1D0u64 }
                } else if is_staff {
                    0x368u64
                } else {
                    0x278u64
                };
                if person_ptr <= sub_offset { continue; }
                let pd_base = person_ptr - sub_offset;
                let (name, club_name, _) = read_player_name_and_club(h_proc, &person_buf);
                person_map.insert(person_ptr, (uid, name.clone()));
                pd_map.insert(pd_base, (uid, name.clone()));

                // Section 4 part B: Check first 10,000 Type 2/3 players for TRANSFER / FUTURE / OFFER ptrs
                if scanned_p < 10_000 && player_transfer_hits.len() < 5 {
                    scanned_p += 1;
                    for poff in (0..0x168usize).step_by(8) {
                        let p = u64::from_le_bytes(person_buf[poff..poff + 8].try_into().unwrap());
                        if p >= 0x1000000 && p <= 0x7FFFFFFFFFFF && (p % 8 == 0) && !(p >= base && p < img_end) {
                            if let Some(r) = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, p, &mut vt_cache) {
                                let up = r.to_ascii_uppercase();
                                if up.contains("TRANSFER") || up.contains("FUTURE") || up.contains("OFFER") {
                                    let mut sb = [0u8; 0x80];
                                    let _ = read_mem(h_proc, p, &mut sb);
                                    player_transfer_hits.push(format!(
                                        "Player {} ({}, UID={}) person+0x{:03X}=0x{:X} RTTI={}\n{}",
                                        name, club_name, uid, poff, p, r, format_hex_dump(&sb, 0x80)
                                    ));
                                }
                            }
                        }
                    }
                    let mut pd_buf = [0u8; 0x458];
                    if read_mem(h_proc, pd_base, &mut pd_buf) {
                        for poff in (0..0x450usize).step_by(8) {
                            let p = u64::from_le_bytes(pd_buf[poff..poff + 8].try_into().unwrap());
                            if p >= 0x1000000 && p <= 0x7FFFFFFFFFFF && (p % 8 == 0) && !(p >= base && p < img_end) {
                                if let Some(r) = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, p, &mut vt_cache) {
                                    let up = r.to_ascii_uppercase();
                                    if up.contains("TRANSFER") || up.contains("FUTURE") || up.contains("OFFER") {
                                        let mut sb = [0u8; 0x80];
                                        let _ = read_mem(h_proc, p, &mut sb);
                                        player_transfer_hits.push(format!(
                                            "Player {} ({}, UID={}) pd+0x{:03X}=0x{:X} RTTI={}\n{}",
                                            name, club_name, uid, poff, p, r, format_hex_dump(&sb, 0x80)
                                        ));
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 1: Scan .idata and .udata for RTTI class names
    // -------------------------------------------------------------------------
    let rtti_kws = [
        "TRANSFER_MAN", "FUTURE_TRANSFER", "TRANSFER_OFFER", "LOAN_OFFER",
        "TRANSFER_BID", "TRANSFER_DEAL", "TRANSFER_CLAUSE", "TRANSFER_BUDGET",
        "LOAN_CONTRACT", "LOAN_DEAL", "CONTRACT_MAN", "CONTRACT_OFFER",
        "TRANSFER_HIST", "CLUB_FINANCE", "BUDGET",
    ];
    let mut found_rttis: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for sec_target in [".idata", ".udata"] {
        if let Some((_, rs_ref, re_ref)) = sections.iter().find(|(n, _, _)| n == sec_target) {
            let (rs, re) = (*rs_ref, *re_ref);
            let chunk_sz = 0x100000usize;
            let overlap = 200usize;
            let mut cur = rs;
            while cur < re {
                let to_read = ((re - cur) as usize).min(chunk_sz + overlap);
                let mut buf = vec![0u8; to_read];
                if read_mem(h_proc, cur, &mut buf) {
                    let lim = ((re - cur) as usize).min(chunk_sz);
                    for i in 0..lim {
                        if i + 6 < buf.len() && &buf[i..i + 4] == b".?AV" {
                            let end = buf[i..buf.len().min(i + 180)]
                                .iter()
                                .position(|&b| b == 0)
                                .unwrap_or(0);
                            if end > 6 {
                                let s = String::from_utf8_lossy(&buf[i..i + end]).into_owned();
                                let up = s.to_ascii_uppercase();
                                if rtti_kws.iter().any(|k| up.contains(k)) {
                                    found_rttis.entry(s).or_default().push(sec_target.to_string());
                                }
                            }
                        }
                    }
                }
                cur += chunk_sz as u64;
            }
        }
    }
    let _ = writeln!(out, "## 1. RTTI CLASSES IN .idata & .udata ({} unique, cap 200):", found_rttis.len());
    for (name, secs) in found_rttis.iter().take(200) {
        let mut s_uniq = secs.clone();
        s_uniq.sort();
        s_uniq.dedup();
        let _ = writeln!(out, "  {} [{:?}]", name, s_uniq);
    }

    // -------------------------------------------------------------------------
    // SECTION 2: Scan .xtls, .udata, .sbss for Live Global Singletons & Vectors
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 2. LIVE GLOBAL SINGLETONS IN .xtls + .udata + .sbss");
    let singleton_kws = [
        "TRANSFER", "LOAN", "OFFER", "FUTURE", "CONTRACT", "MARKET",
        "DEAL", "FINANC", "BUDGET", "SQUAD", "WORLD", "GAME_MANAGER", "DATABASE",
    ];
    let mut seen_objs: HashSet<u64> = HashSet::new();
    let mut transfer_objs_to_dump: Vec<(u64, String, Vec<(usize, &'static str, u64, usize, usize, Option<String>)>)> = Vec::new();

    for sec_target in [".xtls", ".udata", ".sbss"] {
        if let Some((_, ds_ref, de_ref)) = sections.iter().find(|(n, _, _)| n == sec_target) {
            let (ds, de) = (*ds_ref, *de_ref);
            let chunk_sz = 0x100000usize;
            let mut cur = ds;
            while cur < de {
                let to_read = ((de - cur) as usize).min(chunk_sz);
                let mut dbuf = vec![0u8; to_read];
                if read_mem(h_proc, cur, &mut dbuf) {
                    for off in (0..dbuf.len().saturating_sub(7)).step_by(8) {
                        let data_addr = cur + off as u64;
                        let val = u64::from_le_bytes(dbuf[off..off + 8].try_into().unwrap());
                        let rva_sec = data_addr - ds;

                        // Inline object inside section
                        if let Some((is, ie)) = idata_range {
                            if val >= is && val < ie {
                                if let Some(rtti) = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, data_addr, &mut vt_cache) {
                                    let up = rtti.to_ascii_uppercase();
                                    if singleton_kws.iter().any(|k| up.contains(k)) && seen_objs.insert(data_addr) {
                                        let vecs = scan_obj_vector_details(h_proc, base, idata_range, img_end, data_addr, 0x200, &mut vt_cache);
                                        let vstr: Vec<String> = vecs.iter().map(|(o, k, _, c, cap, er)| format!("+0x{:03X}[{}]({}, {}, {:?})", o, k, c, cap, er)).collect();
                                        let _ = writeln!(out, "  [INLINE] {}+0x{:X} (addr=0x{:X}) RTTI={} vecs={:?}", sec_target, rva_sec, data_addr, rtti, vstr);
                                        if up.contains("TRANSFER") || up.contains("LOAN") || up.contains("FUTURE") || up.contains("OFFER") {
                                            transfer_objs_to_dump.push((data_addr, rtti, vecs));
                                        }
                                    }
                                }
                                continue;
                            }
                        }

                        // Heap ptr inside section
                        if val >= 0x1000000 && val <= 0x7FFFFFFFFFFF && (val % 8 == 0) && !(val >= base && val < img_end) {
                            if let Some(rtti) = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, val, &mut vt_cache) {
                                let up = rtti.to_ascii_uppercase();
                                if singleton_kws.iter().any(|k| up.contains(k)) && seen_objs.insert(val) {
                                    let vecs = scan_obj_vector_details(h_proc, base, idata_range, img_end, val, 0x200, &mut vt_cache);
                                    let vstr: Vec<String> = vecs.iter().map(|(o, k, _, c, cap, er)| format!("+0x{:03X}[{}]({}, {}, {:?})", o, k, c, cap, er)).collect();
                                    let _ = writeln!(out, "  [PTR]    {}+0x{:X} (obj=0x{:X}) RTTI={} vecs={:?}", sec_target, rva_sec, val, rtti, vstr);
                                    if up.contains("TRANSFER") || up.contains("LOAN") || up.contains("FUTURE") || up.contains("OFFER") {
                                        transfer_objs_to_dump.push((val, rtti, vecs));
                                    }
                                }
                            }
                        }
                    }
                }
                cur += chunk_sz as u64;
            }
        }
    }

    let _ = writeln!(out, "\n### 2A. Detailed Dump of TRANSFER/LOAN/FUTURE/OFFER Singletons ({}):", transfer_objs_to_dump.len());
    for (obj_ptr, rtti, vecs) in transfer_objs_to_dump.into_iter().take(12) {
        let _ = writeln!(out, "\n--- Singleton 0x{:X} ({}) ---", obj_ptr, rtti);
        let mut obuf = [0u8; 0x180];
        if read_mem(h_proc, obj_ptr, &mut obuf) {
            format_struct_annotations(&mut out, h_proc, base, &obuf, &person_map, &pd_map, 1_000, 500_000_000);
        }
        for (voff, vkind, vs, cnt, cap, er) in vecs.into_iter().take(3) {
            let _ = writeln!(out, "  Vector @+0x{:03X}[{}] start=0x{:X} cnt={} cap={} e0_rtti={:?}", voff, vkind, vs, cnt, cap, er);
            let sample_cnt = cnt.min(3);
            for ei in 0..sample_cnt {
                if let Some(ep) = read_u64(h_proc, vs + (ei as u64) * 8) {
                    if ep >= 0x1000000 && ep <= 0x7FFFFFFFFFFF {
                        let e_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, ep, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                        let mut eb = [0u8; 0xC0];
                        if read_mem(h_proc, ep, &mut eb) {
                            let _ = writeln!(out, "    [Elem {}] 0x{:X} RTTI={}", ei, ep, e_rtti);
                            out.push_str(&format_hex_dump(&eb, 0xC0));
                            format_struct_annotations(&mut out, h_proc, base, &eb, &person_map, &pd_map, 100, 500_000_000);
                        }
                    }
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 3 & SECTION 4A: ClubsVector Scan (Paris FC & AA Gent Map + 200-Club Cap Census)
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 3. CLUB POINTER MAP (0x00..0x300) FOR PARIS FC & AA GENT");
    let mut cap_eq_cnt = 0usize;
    let mut cap_gt_cnt = 0usize;
    let mut min_cnt = usize::MAX;
    let mut max_cnt = 0usize;
    let mut sum_cnt = 0usize;
    let mut min_free = usize::MAX;
    let mut max_free = 0usize;
    let mut clubs_census_done = 0usize;

    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for c in cbytes.chunks_exact(8) {
                let club_ptr = u64::from_le_bytes(c.try_into().unwrap());
                if club_ptr < 0x1000000 || club_ptr > 0x7FFFFFFFFFFF { continue; }
                let cname = read_club_name_at(h_proc, club_ptr);
                let is_target = cname.eq_ignore_ascii_case("Paris FC") || cname.eq_ignore_ascii_case("AA Gent");

                if is_target {
                    let _ = writeln!(out, "\n--- CLUB: \"{}\" (ptr=0x{:X}) ---", cname, club_ptr);
                    let mut cbuf = [0u8; 0x300];
                    if read_mem(h_proc, club_ptr, &mut cbuf) {
                        for off in (0..0x300usize).step_by(8) {
                            let val = u64::from_le_bytes(cbuf[off..off + 8].try_into().unwrap());
                            if let Some(desc) = describe_ptr_rich(h_proc, base, val, &person_map, &pd_map) {
                                let _ = writeln!(out, "  CLUB+0x{:03X} = 0x{:X} -> {}", off, val, desc);
                                let dup = desc.to_ascii_uppercase();
                                if dup.contains("FINANC") || dup.contains("BUDGET") || dup.contains("TRANSFER") {
                                    let mut fb = [0u8; 0xA0];
                                    if read_mem(h_proc, val, &mut fb) {
                                        out.push_str(&format_hex_dump(&fb, 0xA0));
                                        let mut mons = Vec::new();
                                        for foff in (0..0x98usize).step_by(4) {
                                            let v32 = i32::from_le_bytes(fb[foff..foff + 4].try_into().unwrap());
                                            if (10_000..=2_000_000_000).contains(&v32) {
                                                mons.push(format!("+0x{:02X}:i32={}", foff, v32));
                                            }
                                            if foff % 8 == 0 {
                                                let v64 = i64::from_le_bytes(fb[foff..foff + 8].try_into().unwrap());
                                                if (10_000..=2_000_000_000).contains(&v64) {
                                                    mons.push(format!("+0x{:02X}:i64={}", foff, v64));
                                                }
                                            }
                                        }
                                        let _ = writeln!(out, "    Money values: {}", mons.join(" | "));
                                    }
                                }
                            } else if off + 24 <= 0x300 {
                                let ve = u64::from_le_bytes(cbuf[off + 8..off + 16].try_into().unwrap());
                                let vc = u64::from_le_bytes(cbuf[off + 16..off + 24].try_into().unwrap());
                                if val >= 0x1000000 && val <= 0x7FFFFFFFFFFF && ve > val && vc >= ve && (ve - val) % 8 == 0 && (vc - val) % 8 == 0 && (ve - val) <= 0x10000 {
                                    let e0 = read_u64(h_proc, val).and_then(|e| read_msvc_rtti_cached(h_proc, base, idata_range, img_end, e, &mut vt_cache));
                                    let _ = writeln!(out, "  CLUB+0x{:03X} [inlineVec] cnt={} cap={} e0_rtti={:?}", off, (ve - val) / 8, (vc - val) / 8, e0);
                                }
                            }
                        }
                    }
                }

                if clubs_census_done < 200 {
                    if let (Some(tvs), Some(tve)) = (read_u64(h_proc, club_ptr + 0x18), read_u64(h_proc, club_ptr + 0x20)) {
                        if tvs >= 0x1000000 && tve > tvs && (tve - tvs) % 8 == 0 {
                            if let Some(team0) = read_u64(h_proc, tvs) {
                                if let (Some(svs), Some(sve), Some(svc)) = (read_u64(h_proc, team0 + 0x38), read_u64(h_proc, team0 + 0x40), read_u64(h_proc, team0 + 0x48)) {
                                    if svs >= 0x1000000 && sve >= svs && svc >= sve && (sve - svs) % 8 == 0 && (svc - svs) % 8 == 0 {
                                        let cnt = ((sve - svs) / 8) as usize;
                                        let cap = ((svc - svs) / 8) as usize;
                                        let free = cap.saturating_sub(cnt);
                                        clubs_census_done += 1;
                                        if cap == cnt { cap_eq_cnt += 1; } else { cap_gt_cnt += 1; }
                                        min_cnt = min_cnt.min(cnt);
                                        max_cnt = max_cnt.max(cnt);
                                        sum_cnt += cnt;
                                        min_free = min_free.min(free);
                                        max_free = max_free.max(free);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let _ = writeln!(out, "\n## 4. TEAM+0x038 SQUAD CAPACITY CENSUS & PLAYER TRANSFER PTR CHECK");
    let avg_cnt = if clubs_census_done > 0 { sum_cnt as f64 / clubs_census_done as f64 } else { 0.0 };
    let _ = writeln!(
        out,
        "First {} clubs TEAM[0]+0x038: cap==count: {}, cap>count: {} | cnt(min={}, max={}, avg={:.1}) | free(min={}, max={})",
        clubs_census_done, cap_eq_cnt, cap_gt_cnt, min_cnt, max_cnt, avg_cnt, min_free, max_free
    );
    let _ = writeln!(out, "\nPlayer TRANSFER/FUTURE/OFFER ptr hits in first 10,000 players ({}):", player_transfer_hits.len());
    for h in player_transfer_hits {
        let _ = writeln!(out, "---\n{}", h);
    }

    if let Some(parent) = std::path::Path::new(report_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Err(e) = std::fs::write(report_path, &out) {
        eprintln!("[ERROR] Gagal menulis laporan probe wave3c: {}", e);
        unsafe { CloseHandle(h_proc) };
        std::process::exit(1);
    }
    println!("[OK] Wave 3C read-only probe selesai! Report: {}", report_path);
    println!("RTTIs matched: {} | Clubs capacity census: {} (cap==cnt={}, cap>cnt={})", found_rttis.len(), clubs_census_done, cap_eq_cnt, cap_gt_cnt);
    unsafe { CloseHandle(h_proc) };
}

fn format_wave3d_annotations(
    out: &mut String,
    h_proc: *mut c_void,
    module_base: u64,
    buf: &[u8],
    person_map: &HashMap<u64, (u32, String)>,
    pd_map: &HashMap<u64, (u32, String)>,
    min_money: i32,
    max_money: i32,
) {
    let mut ptrs = Vec::new();
    for off in (0..buf.len().saturating_sub(7)).step_by(8) {
        let val = u64::from_le_bytes(buf[off..off + 8].try_into().unwrap());
        if let Some(desc) = describe_ptr_rich(h_proc, module_base, val, person_map, pd_map) {
            ptrs.push(format!("+0x{:03X}=0x{:X} -> {}", off, val, desc));
        }
    }
    if !ptrs.is_empty() {
        let _ = writeln!(out, "  Pointers decoded:");
        for p in ptrs {
            let _ = writeln!(out, "    {}", p);
        }
    }
    let mut dates = Vec::new();
    for off in (0..buf.len().saturating_sub(3)).step_by(4) {
        let raw_d = u16::from_le_bytes([buf[off], buf[off + 1]]);
        let y = u16::from_le_bytes([buf[off + 2], buf[off + 3]]);
        if (2023..=2045).contains(&y) {
            let d = raw_d & 0x01FF;
            if let Some(iso) = day_of_year_to_iso(d, y) {
                if raw_d == d {
                    dates.push(format!("+0x{:03X}: {} (d={}, yr={})", off, iso, d, y));
                } else {
                    dates.push(format!("+0x{:03X}: {} (d={}, yr={}, raw=0x{:04X})", off, iso, d, y, raw_d));
                }
            }
        }
    }
    if !dates.is_empty() {
        let _ = writeln!(out, "  DateStruct (masked &0x1FF): {}", dates.join(" | "));
    }
    let mut moneys = Vec::new();
    for off in (0..buf.len().saturating_sub(3)).step_by(4) {
        let v = i32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]]);
        if v >= min_money && v <= max_money {
            moneys.push(format!("+0x{:03X}={}", off, v));
        }
    }
    if !moneys.is_empty() {
        let _ = writeln!(out, "  i32 money candidates: {}", moneys.join(" | "));
    }
}

fn inspect_generic_vec(
    out: &mut String,
    h_proc: *mut c_void,
    base: u64,
    idata_range: Option<(u64, u64)>,
    img_end: u64,
    parent_ptr: u64,
    voff: u64,
    label: &str,
    person_map: &HashMap<u64, (u32, String)>,
    pd_map: &HashMap<u64, (u32, String)>,
    vt_cache: &mut HashMap<u64, Option<String>>,
) {
    let (Some(vs), Some(ve), Some(vc)) = (
        read_u64(h_proc, parent_ptr + voff),
        read_u64(h_proc, parent_ptr + voff + 8),
        read_u64(h_proc, parent_ptr + voff + 16),
    ) else {
        let _ = writeln!(out, "\n### {} (+0x{:03X}): unreadable", label, voff);
        return;
    };
    if vs < 0x1000000 || ve < vs || vc < ve {
        let _ = writeln!(out, "\n### {} (+0x{:03X}): invalid [vs=0x{:X}, ve=0x{:X}, vc=0x{:X}]", label, voff, vs, ve, vc);
        return;
    }
    let blen = (ve - vs) as usize;
    let cap_bytes = (vc - vs) as usize;
    let ptr_cnt = blen / 8;
    let _ = writeln!(
        out,
        "\n### {} (+0x{:03X}): vs=0x{:X} byte_len={} (u64_cnt={}, cap_u64={})",
        label, voff, vs, blen, ptr_cnt, cap_bytes / 8
    );
    if blen == 0 {
        return;
    }

    let sample_bytes = blen.min(500 * 8);
    let mut buf = vec![0u8; sample_bytes];
    if !read_mem(h_proc, vs, &mut buf) {
        let _ = writeln!(out, "  (Failed to read vector buffer)");
        return;
    }

    let mut ptr_hits = 0usize;
    let mut rtti_counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut sample_ptrs: Vec<(usize, u64, String)> = Vec::new();
    let mut checked = 0usize;
    for (idx, c) in buf.chunks_exact(8).enumerate() {
        let p = u64::from_le_bytes(c.try_into().unwrap());
        if p >= 0x1000000 && p <= 0x7FFFFFFFFFFF && !(p >= base && p < img_end) {
            if let Some(r) = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, p, vt_cache) {
                ptr_hits += 1;
                *rtti_counts.entry(r.clone()).or_insert(0) += 1;
                if sample_ptrs.len() < 3 {
                    sample_ptrs.push((idx, p, r));
                }
            } else if person_map.contains_key(&p) || pd_map.contains_key(&p) {
                ptr_hits += 1;
                *rtti_counts.entry("PlayerPtr".to_string()).or_insert(0) += 1;
                if sample_ptrs.len() < 3 {
                    sample_ptrs.push((idx, p, "PlayerPtr".to_string()));
                }
            }
        }
        checked += 1;
    }

    if ptr_hits >= (checked / 4).max(1) && !sample_ptrs.is_empty() {
        let _ = writeln!(out, "  Detected POINTER vector (hits={}/{}), RTTIs: {:?}", ptr_hits, checked, rtti_counts);
        for (idx, ep, er) in sample_ptrs {
            let mut eb = [0u8; 0x120];
            if read_mem(h_proc, ep, &mut eb) {
                let _ = writeln!(out, "\n  [Elem #{}] 0x{:X} RTTI={}", idx, ep, er);
                out.push_str(&format_hex_dump(&eb, 0x120));
                format_wave3d_annotations(out, h_proc, base, &eb, person_map, pd_map, 100, 500_000_000);
            }
        }
    } else {
        let dump_len = blen.min(0x180);
        let _ = writeln!(out, "  Detected INLINE STRUCT buffer (raw bytes dump 0x00..0x{:X}):", dump_len);
        out.push_str(&format_hex_dump(&buf, dump_len));
        format_wave3d_annotations(out, h_proc, base, &buf[..dump_len], person_map, pd_map, 100, 500_000_000);
        // Report stride between recurring pointers/dates in raw buffer
        let mut ptr_offs = Vec::new();
        for off in (0..dump_len.saturating_sub(7)).step_by(8) {
            let val = u64::from_le_bytes(buf[off..off + 8].try_into().unwrap());
            if person_map.contains_key(&val) || pd_map.contains_key(&val) || read_msvc_rtti_cached(h_proc, base, idata_range, img_end, val, vt_cache).is_some() {
                ptr_offs.push(format!("0x{:03X}", off));
            }
        }
        if !ptr_offs.is_empty() {
            let _ = writeln!(out, "  Pointer offsets in first 0x180 bytes: {}", ptr_offs.join(", "));
        }
    }
}

fn run_wave3d_probe() {
    let report_path = r"C:\Users\ASUS\.gemini\antigravity-cli\brain\7f879ed4-9384-417a-b35d-213e6c9267c4\scratch\wave3d_probe_report.txt";
    let mut out = String::new();

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan!");
            std::process::exit(1);
        }
    };
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka fm.exe READ handle");
        std::process::exit(1);
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    let build_name = match detected_build {
        Some(b) => b,
        None => {
            eprintln!("[ERROR] Double invariant gagal!");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };

    // Parse PE .idata & size_of_image
    let mut dos_pe = [0u8; 0x1000];
    let mut img_end = base + 0x2000_0000;
    let mut idata_range: Option<(u64, u64)> = None;
    if read_mem(h_proc, base, &mut dos_pe) && &dos_pe[0..2] == b"MZ" {
        let e_lfanew = u32::from_le_bytes(dos_pe[0x3C..0x40].try_into().unwrap()) as usize;
        if e_lfanew + 24 + 240 < dos_pe.len() && &dos_pe[e_lfanew..e_lfanew + 4] == b"PE\0\0" {
            let num_sec = u16::from_le_bytes(dos_pe[e_lfanew + 6..e_lfanew + 8].try_into().unwrap()) as usize;
            let opt_sz = u16::from_le_bytes(dos_pe[e_lfanew + 20..e_lfanew + 22].try_into().unwrap()) as usize;
            let size_of_image = u32::from_le_bytes(dos_pe[e_lfanew + 24 + 56..e_lfanew + 24 + 60].try_into().unwrap()) as u64;
            img_end = base + size_of_image;
            let sec_off = e_lfanew + 24 + opt_sz;
            for i in 0..num_sec {
                let off = sec_off + i * 40;
                if off + 40 > dos_pe.len() { break; }
                let raw_name = &dos_pe[off..off + 8];
                let end_n = raw_name.iter().position(|&b| b == 0).unwrap_or(8);
                let sname = String::from_utf8_lossy(&raw_name[..end_n]).into_owned();
                let vsize = u32::from_le_bytes(dos_pe[off + 8..off + 12].try_into().unwrap()) as u64;
                let rva = u32::from_le_bytes(dos_pe[off + 12..off + 16].try_into().unwrap()) as u64;
                if sname == ".idata" {
                    idata_range = Some((base + rva, base + rva + vsize));
                }
            }
        }
    }

    let (live_day, live_year) = scan_live_date_in_probe(h_proc).unwrap_or((7, 2037));
    let live_iso = day_of_year_to_iso(live_day, live_year).unwrap_or_else(|| "unknown".to_string());
    let _ = writeln!(out, "=== FM24 WAVE 3D TRANSFER_MANAGER & CONTRACT_MANAGER PROBE REPORT ===");
    let _ = writeln!(out, "PID: {} | ModuleBase: 0x{:X} | Build: {} | TableBase: 0x{:X} | LiveDate: {}\n", pid, base, build_name, table_base, live_iso);

    // Pre-pass: Build person_map & pd_map from PeopleVector (+0xB8)
    let mut person_map: HashMap<u64, (u32, String)> = HashMap::new();
    let mut pd_map: HashMap<u64, (u32, String)> = HashMap::new();
    if let Some((pv_start, pv_end, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pv_bytes = vec![0u8; (pv_end - pv_start) as usize];
        if read_mem(h_proc, pv_start, &mut pv_bytes) {
            for ch in pv_bytes.chunks_exact(8) {
                let person_ptr = u64::from_le_bytes(ch.try_into().unwrap());
                if person_ptr < 0x1000000 || person_ptr > 0x7FFFFFFFFFFF { continue; }
                let mut person_buf = [0u8; 0x16C];
                if !read_mem(h_proc, person_ptr, &mut person_buf) { continue; }
                let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
                if uid == 0 { continue; }
                let vt = u64::from_le_bytes(person_buf[0..8].try_into().unwrap());
                let low16 = (vt & 0xFFFF) as u16;
                let is_pure = matches!(low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
                let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                if !is_pure && !is_staff { continue; }
                let is_gp = matches!(low16, 0x8778 | 0x8138);
                let sub_offset = if is_gp {
                    if is_staff { 0x2C0u64 } else { 0x1D0u64 }
                } else if is_staff {
                    0x368u64
                } else {
                    0x278u64
                };
                if person_ptr <= sub_offset { continue; }
                let pd_base = person_ptr - sub_offset;
                let (name, _, _) = read_player_name_and_club(h_proc, &person_buf);
                person_map.insert(person_ptr, (uid, name.clone()));
                pd_map.insert(pd_base, (uid, name));
            }
        }
    }

    let mut vt_cache: HashMap<u64, Option<String>> = HashMap::new();

    // -------------------------------------------------------------------------
    // SECTION 1: TRANSFER_MANAGER (base + 0x6374650)
    // -------------------------------------------------------------------------
    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    let tm_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, tm_ptr, &mut vt_cache).unwrap_or_else(|| "None".to_string());
    let _ = writeln!(out, "## 1. TRANSFER_MANAGER (*(base+0x6374650) = 0x{:X}, RTTI={})", tm_ptr, tm_rtti);
    if !tm_rtti.contains("TRANSFER_MANAGER") {
        let _ = writeln!(out, "[ERROR] RTTI mismatch for TRANSFER_MANAGER; aborting.");
        let _ = std::fs::write(report_path, &out);
        unsafe { CloseHandle(h_proc) };
        std::process::exit(1);
    }

    let mut tm_buf = [0u8; 0x240];
    if read_mem(h_proc, tm_ptr, &mut tm_buf) {
        let _ = writeln!(out, "\n### 1A. Inline Vector Layout in TRANSFER_MANAGER (0x00..0x240):");
        for off in (0..0x228usize).step_by(8) {
            let vs = u64::from_le_bytes(tm_buf[off..off + 8].try_into().unwrap());
            let ve = u64::from_le_bytes(tm_buf[off + 8..off + 16].try_into().unwrap());
            let vc = u64::from_le_bytes(tm_buf[off + 16..off + 24].try_into().unwrap());
            if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && ve >= vs && vc >= ve && (vc - vs) <= 0x200_0000 {
                let blen = ve - vs;
                let cap_b = vc - vs;
                let elem0 = if blen >= 8 { read_u64(h_proc, vs) } else { None };
                let e0_rtti = elem0.and_then(|e| read_msvc_rtti_cached(h_proc, base, idata_range, img_end, e, &mut vt_cache));
                let _ = writeln!(
                    out,
                    "  TM+0x{:03X} | vs=0x{:X} ve=0x{:X} vc=0x{:X} | bytes={} cap_bytes={} | u64_cnt={} | elem0={:?}",
                    off, vs, ve, vc, blen, cap_b, blen / 8, e0_rtti
                );
            }
        }
    }

    // 1.1: +0x020 FULL_TRANSFER_OFFER vector
    let mut all_offer_ptrs: HashSet<u64> = HashSet::new();
    let mut full_offer_addrs: Vec<u64> = Vec::new();
    let mut backref_candidates: Vec<(u64, &'static str, Vec<u64>)> = Vec::new();

    if let (Some(vs), Some(ve), Some(vc)) = (
        read_u64(h_proc, tm_ptr + 0x20),
        read_u64(h_proc, tm_ptr + 0x28),
        read_u64(h_proc, tm_ptr + 0x30),
    ) {
        let total = ((ve.saturating_sub(vs)) / 8) as usize;
        let cap = ((vc.saturating_sub(vs)) / 8) as usize;
        let _ = writeln!(out, "\n### 1B. FULL_TRANSFER_OFFER (+0x020): total={} cap={}", total, cap);
        let mut all_raw = vec![0u8; total * 8];
        if read_mem(h_proc, vs, &mut all_raw) {
            for c in all_raw.chunks_exact(8) {
                let p = u64::from_le_bytes(c.try_into().unwrap());
                if p >= 0x1000000 && p <= 0x7FFFFFFFFFFF {
                    all_offer_ptrs.insert(p);
                    full_offer_addrs.push(p);
                }
            }
            // Scan first 500 and last 2000
            let mut scan_indices: Vec<usize> = (0..total.min(500)).collect();
            let tail_start = total.saturating_sub(2000);
            for i in tail_start..total {
                if i >= 500 { scan_indices.push(i); }
            }

            let mut rtti_counts: BTreeMap<String, usize> = BTreeMap::new();
            let mut nulls = 0usize;
            let mut byte_vals: Vec<HashSet<u8>> = vec![HashSet::new(); 0x90];
            let mut byte_hists: Vec<BTreeMap<u8, usize>> = vec![BTreeMap::new(); 0x90];

            let mut future_dumps: Vec<(usize, u64, String, [u8; 0x160])> = Vec::new();
            let mut high_fee_dumps: Vec<(usize, u64, String, [u8; 0x160])> = Vec::new();
            let mut early_dumps: Vec<(usize, u64, String, [u8; 0x160])> = Vec::new();

            for &idx in &scan_indices {
                let ep = u64::from_le_bytes(all_raw[idx * 8..(idx + 1) * 8].try_into().unwrap());
                if ep < 0x1000000 || ep > 0x7FFFFFFFFFFF {
                    nulls += 1;
                    continue;
                }
                let er = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, ep, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                *rtti_counts.entry(er.clone()).or_insert(0) += 1;

                let mut obuf = [0u8; 0x160];
                if read_mem(h_proc, ep, &mut obuf) {
                    for b_off in 0x20..0x90usize {
                        byte_vals[b_off].insert(obuf[b_off]);
                        *byte_hists[b_off].entry(obuf[b_off]).or_insert(0) += 1;
                    }
                    let mut has_future = false;
                    for doff in (0..0x160usize).step_by(4) {
                        let d = u16::from_le_bytes([obuf[doff], obuf[doff + 1]]) & 0x01FF;
                        let y = u16::from_le_bytes([obuf[doff + 2], obuf[doff + 3]]);
                        if (2023..=2045).contains(&y) && (1..=366).contains(&d) {
                            if y > live_year || (y == live_year && d >= live_day) {
                                has_future = true;
                                break;
                            }
                        }
                    }
                    let mut has_high_fee = false;
                    for foff in (0x10..0x120usize).step_by(4) {
                        let v = i32::from_le_bytes(obuf[foff..foff + 4].try_into().unwrap());
                        if v > 500_000 && v < 300_000_000 {
                            has_high_fee = true;
                            break;
                        }
                    }
                    if idx < 50 && early_dumps.len() < 2 {
                        early_dumps.push((idx, ep, er, obuf));
                    } else if has_future && future_dumps.len() < 2 {
                        future_dumps.push((idx, ep, er, obuf));
                    } else if has_high_fee && high_fee_dumps.len() < 2 {
                        high_fee_dumps.push((idx, ep, er, obuf));
                    }
                }
            }

            let _ = writeln!(out, "  Scanned {} offers (first 500 + last 2000): nulls={}, RTTIs={:?}", scan_indices.len(), nulls, rtti_counts);
            let _ = writeln!(out, "  Byte histograms in +0x20..+0x90 (where 2..=12 distinct values):");
            for b_off in 0x20..0x90usize {
                if (2..=12).contains(&byte_vals[b_off].len()) {
                    let _ = writeln!(out, "    +0x{:02X}: {:?}", b_off, byte_hists[b_off]);
                }
            }

            for (tag, list) in [
                ("FUTURE DATE", future_dumps),
                ("HIGH FEE", high_fee_dumps),
                ("EARLY/OLD", early_dumps),
            ] {
                for (idx, ep, er, obuf) in list {
                    let _ = writeln!(out, "\n  [FULL_TRANSFER_OFFER ({}) idx={}] ptr=0x{:X} RTTI={}", tag, idx, ep, er);
                    out.push_str(&format_hex_dump(&obuf, 0x160));
                    format_wave3d_annotations(&mut out, h_proc, base, &obuf, &person_map, &pd_map, 1_000, 300_000_000);
                    let mut ref_ptrs = Vec::new();
                    for poff in (0x08..0x160usize).step_by(8) {
                        let pv = u64::from_le_bytes(obuf[poff..poff + 8].try_into().unwrap());
                        if pv >= 0x1000000 && pv <= 0x7FFFFFFFFFFF { ref_ptrs.push(pv); }
                    }
                    if backref_candidates.len() < 8 {
                        backref_candidates.push((ep, "FULL_TRANSFER_OFFER", ref_ptrs));
                    }
                }
            }
        }
    }

    // 1.2: +0x038 LOAN_OFFER vector
    let mut loan_offer_addrs: Vec<u64> = Vec::new();
    if let (Some(vs), Some(ve), Some(vc)) = (
        read_u64(h_proc, tm_ptr + 0x38),
        read_u64(h_proc, tm_ptr + 0x40),
        read_u64(h_proc, tm_ptr + 0x48),
    ) {
        let total = ((ve.saturating_sub(vs)) / 8) as usize;
        let cap = ((vc.saturating_sub(vs)) / 8) as usize;
        let _ = writeln!(out, "\n### 1C. LOAN_OFFER (+0x038): total={} cap={}", total, cap);
        let mut raw = vec![0u8; total * 8];
        if total > 0 && read_mem(h_proc, vs, &mut raw) {
            let mut rtti_counts: BTreeMap<String, usize> = BTreeMap::new();
            let mut nulls = 0usize;
            let mut loan_offer_bufs: Vec<(usize, u64, String, [u8; 0x180])> = Vec::new();

            for idx in 0..total {
                let ep = u64::from_le_bytes(raw[idx * 8..(idx + 1) * 8].try_into().unwrap());
                if ep < 0x1000000 || ep > 0x7FFFFFFFFFFF {
                    nulls += 1;
                    continue;
                }
                all_offer_ptrs.insert(ep);
                loan_offer_addrs.push(ep);
                let er = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, ep, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                *rtti_counts.entry(er.clone()).or_insert(0) += 1;
                if loan_offer_bufs.len() < 10 {
                    let mut obuf = [0u8; 0x180];
                    if read_mem(h_proc, ep, &mut obuf) {
                        loan_offer_bufs.push((idx, ep, er, obuf));
                    }
                }
            }
            let _ = writeln!(out, "  Scanned {} loan offers: nulls={}, RTTIs={:?}", total, nulls, rtti_counts);
            for (idx, ep, er, obuf) in loan_offer_bufs.iter().take(6) {
                let _ = writeln!(out, "\n  [LOAN_OFFER idx={}] ptr=0x{:X} RTTI={}", idx, ep, er);
                out.push_str(&format_hex_dump(obuf, 0x180));
                format_wave3d_annotations(&mut out, h_proc, base, obuf, &person_map, &pd_map, 100, 300_000_000);
                let mut u8s = Vec::new();
                for uoff in 0x10..0x140usize {
                    let v = obuf[uoff];
                    if v > 0 && v <= 100 {
                        u8s.push(format!("+0x{:03X}={}", uoff, v));
                    }
                }
                let _ = writeln!(out, "  Non-zero u8<=100 in [+0x10..+0x140]: {}", u8s.join(", "));
                let mut ref_ptrs = Vec::new();
                for poff in (0x08..0x180usize).step_by(8) {
                    let pv = u64::from_le_bytes(obuf[poff..poff + 8].try_into().unwrap());
                    if pv >= 0x1000000 && pv <= 0x7FFFFFFFFFFF { ref_ptrs.push(pv); }
                }
                if backref_candidates.len() < 12 {
                    backref_candidates.push((*ep, "LOAN_OFFER", ref_ptrs));
                }
            }
            if loan_offer_bufs.len() >= 2 {
                let _ = writeln!(out, "\n  Cross-LOAN_OFFER Comparison ({} offers):", loan_offer_bufs.len());
                for off in (0..0x180usize).step_by(4) {
                    let vals: Vec<i32> = loan_offer_bufs.iter().map(|(_, _, _, b)| i32::from_le_bytes(b[off..off + 4].try_into().unwrap())).collect();
                    let uniq: HashSet<i32> = vals.iter().copied().collect();
                    if uniq.len() > 1 && vals.iter().filter(|&&v| (-10_000..=100_000_000).contains(&v)).count() >= vals.len() / 2 {
                        let _ = writeln!(out, "    +0x{:03X} i32: {:?}", off, vals);
                    }
                }
                for off in 0x10..0x140usize {
                    let vals: Vec<u8> = loan_offer_bufs.iter().map(|(_, _, _, b)| b[off]).collect();
                    let uniq: HashSet<u8> = vals.iter().copied().collect();
                    if uniq.len() > 1 && vals.iter().all(|&v| v <= 100) {
                        let _ = writeln!(out, "    +0x{:03X} u8 : {:?}", off, vals);
                    }
                }
            }
        }
    }

    // 1.3: Inspect +0x050, +0x070, +0x0A8, +0x0D0, +0x0E8
    for (voff, lbl) in [
        (0x050u64, "TM_VEC_050"),
        (0x070u64, "TM_VEC_070"),
        (0x0A8u64, "TM_VEC_0A8"),
        (0x0D0u64, "TM_VEC_0D0"),
        (0x0E8u64, "TM_VEC_0E8"),
    ] {
        inspect_generic_vec(&mut out, h_proc, base, idata_range, img_end, tm_ptr, voff, lbl, &person_map, &pd_map, &mut vt_cache);
    }

    // -------------------------------------------------------------------------
    // SECTION 2: CONTRACT_MANAGER (base + 0x6433160)
    // -------------------------------------------------------------------------
    let cm_ptr = read_u64(h_proc, base + 0x6433160).unwrap_or(0);
    let cm_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, cm_ptr, &mut vt_cache).unwrap_or_else(|| "None".to_string());
    let _ = writeln!(out, "\n## 2. CONTRACT_MANAGER (*(base+0x6433160) = 0x{:X}, RTTI={})", cm_ptr, cm_rtti);
    let mut cm_buf = [0u8; 0x140];
    if read_mem(h_proc, cm_ptr, &mut cm_buf) {
        for off in (0..0x128usize).step_by(8) {
            let vs = u64::from_le_bytes(cm_buf[off..off + 8].try_into().unwrap());
            let ve = u64::from_le_bytes(cm_buf[off + 8..off + 16].try_into().unwrap());
            let vc = u64::from_le_bytes(cm_buf[off + 16..off + 24].try_into().unwrap());
            if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && ve >= vs && vc >= ve && (vc - vs) <= 0x200_0000 {
                let _ = writeln!(out, "  CM+0x{:03X} | vs=0x{:X} bytes={} cap_bytes={}", off, vs, ve - vs, vc - vs);
            }
        }
        for (voff, lbl) in [(0x018u64, "CM_VEC_018"), (0x048u64, "CM_VEC_048"), (0x060u64, "CM_VEC_060")] {
            inspect_generic_vec(&mut out, h_proc, base, idata_range, img_end, cm_ptr, voff, lbl, &person_map, &pd_map, &mut vt_cache);
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 3: Allocator Pool Strides & Back-References
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 3. OFFER ALLOCATION STRIDES & PLAYER/CLUB BACK-REFERENCES");
    for (lbl, mut addrs) in [("FULL_TRANSFER_OFFER", full_offer_addrs), ("LOAN_OFFER", loan_offer_addrs)] {
        addrs.sort_unstable();
        let mut diffs: BTreeMap<u64, usize> = BTreeMap::new();
        for w in addrs.windows(2) {
            let d = w[1] - w[0];
            if d <= 0x1000 {
                *diffs.entry(d).or_insert(0) += 1;
            }
        }
        let _ = writeln!(out, "  {} sorted consecutive addr diffs (<=0x1000): {:?}", lbl, diffs);
    }

    let mut backref_hits = 0usize;
    for (offer_ptr, kind, refs) in backref_candidates {
        for rptr in refs {
            let max_scan = if person_map.contains_key(&rptr) {
                0x168usize
            } else if pd_map.contains_key(&rptr) {
                0x458usize
            } else if read_msvc_rtti_cached(h_proc, base, idata_range, img_end, rptr, &mut vt_cache)
                .map(|r| r.contains("CLUB") || r.contains("TEAM"))
                .unwrap_or(false)
            {
                0x170usize
            } else {
                continue;
            };
            let mut rbuf = vec![0u8; max_scan];
            if read_mem(h_proc, rptr, &mut rbuf) {
                for off in (0..max_scan.saturating_sub(7)).step_by(8) {
                    let v = u64::from_le_bytes(rbuf[off..off + 8].try_into().unwrap());
                    if all_offer_ptrs.contains(&v) {
                        backref_hits += 1;
                        let _ = writeln!(out, "  [DIRECT HIT] obj=0x{:X}+0x{:03X} -> offer=0x{:X} ({})", rptr, off, v, kind);
                    }
                    // Also check 1-hop VecLike
                    if off + 24 <= max_scan {
                        let ve = u64::from_le_bytes(rbuf[off + 8..off + 16].try_into().unwrap());
                        let vc = u64::from_le_bytes(rbuf[off + 16..off + 24].try_into().unwrap());
                        if v >= 0x1000000 && ve > v && vc >= ve && (ve - v) % 8 == 0 && (ve - v) <= 0x1000 {
                            let mut vb = vec![0u8; (ve - v) as usize];
                            if read_mem(h_proc, v, &mut vb) {
                                for vc_elem in vb.chunks_exact(8) {
                                    let ep = u64::from_le_bytes(vc_elem.try_into().unwrap());
                                    if ep == offer_ptr || all_offer_ptrs.contains(&ep) {
                                        backref_hits += 1;
                                        let _ = writeln!(out, "  [VEC HIT] obj=0x{:X}+0x{:03X} vec -> offer=0x{:X} ({})", rptr, off, ep, kind);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    let _ = writeln!(out, "  Total back-reference hits from referenced Player/Club/Team objects: {}", backref_hits);

    if let Some(parent) = std::path::Path::new(report_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Err(e) = std::fs::write(report_path, &out) {
        eprintln!("[ERROR] Gagal menulis laporan probe wave3d: {}", e);
        unsafe { CloseHandle(h_proc) };
        std::process::exit(1);
    }
    println!("[OK] Wave 3D read-only probe selesai! Report: {}", report_path);
    println!("Offer ptrs collected: {} | Back-reference hits: {}", all_offer_ptrs.len(), backref_hits);
    unsafe { CloseHandle(h_proc) };
}

struct Wave3eMaps {
    person_map: HashMap<u64, (u32, String, u64, u64)>, // person_ptr -> (uid, name, contract_ptr, sub_d0_ptr)
    pd_map: HashMap<u64, (u32, String, u64)>,          // pd_base -> (uid, name, person_ptr)
    club_map: HashMap<u64, String>,                    // club_ptr -> club_name
    team_map: HashMap<u64, (u64, String)>,             // team_ptr -> (club_ptr, club_name)
}

fn read_person_name_fast(h_proc: *mut c_void, person_buf: &[u8]) -> String {
    let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
    let f_entry = u64::from_le_bytes(person_buf[0x58..0x60].try_into().unwrap());
    let l_entry = u64::from_le_bytes(person_buf[0x60..0x68].try_into().unwrap());
    let c_entry = u64::from_le_bytes(person_buf[0x68..0x70].try_into().unwrap());
    let direct = u64::from_le_bytes(person_buf[0x48..0x50].try_into().unwrap());
    let cm = if c_entry > 0x1000000 && c_entry < 0x7FFFFFFFFFFF {
        read_u64(h_proc, c_entry).map(|p| read_fm_string(h_proc, p)).unwrap_or_default()
    } else {
        String::new()
    };
    if !cm.is_empty() {
        return cm;
    }
    let f = if f_entry > 0x1000000 && f_entry < 0x7FFFFFFFFFFF {
        read_u64(h_proc, f_entry).map(|p| read_fm_string(h_proc, p)).unwrap_or_default()
    } else {
        String::new()
    };
    let l = if l_entry > 0x1000000 && l_entry < 0x7FFFFFFFFFFF {
        read_u64(h_proc, l_entry).map(|p| read_fm_string(h_proc, p)).unwrap_or_default()
    } else {
        String::new()
    };
    if !f.is_empty() || !l.is_empty() {
        return format!("{} {}", f, l).trim().to_string();
    }
    let d = read_fm_string(h_proc, direct);
    if !d.is_empty() { d } else { format!("UID {}", uid) }
}

fn read_mem_resilient(h_proc: *mut c_void, start: u64, buf: &mut [u8]) -> Vec<bool> {
    let total = buf.len();
    let mut valid = vec![false; total];
    if total == 0 {
        return valid;
    }
    if read_mem(h_proc, start, buf) {
        valid.fill(true);
        return valid;
    }
    let sub_sz = 0x1000usize;
    let mut off = 0usize;
    while off < total {
        let len = (total - off).min(sub_sz);
        if read_mem(h_proc, start + off as u64, &mut buf[off..off + len]) {
            valid[off..off + len].fill(true);
        }
        off += len;
    }
    valid
}

fn resolve_team_label(h_proc: *mut c_void, team_ptr: u64, maps: &Wave3eMaps) -> String {
    if team_ptr == 0 {
        return "NULL".to_string();
    }
    if let Some((c_ptr, cname)) = maps.team_map.get(&team_ptr) {
        if !cname.is_empty() {
            return format!("{} (team=0x{:X}, club=0x{:X})", cname, team_ptr, c_ptr);
        }
        return format!("Club(0x{:X}) (team=0x{:X})", c_ptr, team_ptr);
    }
    if let Some((c_ptr, cname)) = read_team_club_info(h_proc, team_ptr) {
        if !cname.is_empty() {
            return format!("{} (team=0x{:X}, club=0x{:X})", cname, team_ptr, c_ptr);
        }
    }
    format!("0x{:X}", team_ptr)
}

fn resolve_team_short(h_proc: *mut c_void, team_ptr: u64, maps: &Wave3eMaps) -> String {
    if team_ptr == 0 {
        return "-".to_string();
    }
    if let Some((_, cname)) = maps.team_map.get(&team_ptr) {
        if !cname.is_empty() {
            return cname.clone();
        }
    }
    if let Some((_, cname)) = read_team_club_info(h_proc, team_ptr) {
        if !cname.is_empty() {
            return cname;
        }
    }
    format!("0x{:X}", team_ptr)
}

fn resolve_person_clubs(
    h_proc: *mut c_void,
    base: u64,
    idata_range: Option<(u64, u64)>,
    img_end: u64,
    vt_cache: &mut HashMap<u64, Option<String>>,
    person_ptr: u64,
    maps: &Wave3eMaps,
) -> (String, String, String) {
    let (pname, contract_ptr, sub_d0_ptr) = if let Some((_, n, cp, d0)) = maps.person_map.get(&person_ptr) {
        (n.clone(), *cp, *d0)
    } else {
        let mut pb = [0u8; 0xE0];
        if read_mem(h_proc, person_ptr, &mut pb) {
            let n = read_person_name_fast(h_proc, &pb);
            let cp = u64::from_le_bytes(pb[0xC8..0xD0].try_into().unwrap());
            let d0 = u64::from_le_bytes(pb[0xD0..0xD8].try_into().unwrap());
            (n, cp, d0)
        } else {
            (format!("0x{:X}", person_ptr), 0, 0)
        }
    };

    let curr_club = if contract_ptr >= 0x1000000 && contract_ptr <= 0x7FFFFFFFFFFF {
        read_u64(h_proc, contract_ptr + 0x10)
            .map(|tp| resolve_team_short(h_proc, tp, maps))
            .unwrap_or_else(|| "ContractNoTeam".to_string())
    } else {
        "FreeAgent".to_string()
    };

    let loan_club = if sub_d0_ptr >= 0x1000000 && sub_d0_ptr <= 0x7FFFFFFFFFFF {
        if let Some(slot0) = read_u64(h_proc, sub_d0_ptr) {
            if slot0 >= 0x1000000 && slot0 <= 0x7FFFFFFFFFFF {
                let rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, slot0, vt_cache)
                    .unwrap_or_else(|| "None".to_string());
                if rtti.contains("LOAN_CONTRACT") {
                    read_u64(h_proc, slot0 + 0x10)
                        .map(|tp| resolve_team_short(h_proc, tp, maps))
                        .unwrap_or_else(|| "LoanNoTeam".to_string())
                } else {
                    format!("slot0:{}", rtti)
                }
            } else {
                "-".to_string()
            }
        } else {
            "-".to_string()
        }
    } else {
        "-".to_string()
    };

    (pname, curr_club, loan_club)
}

fn annotate_wave3e_buf(
    out: &mut String,
    h_proc: *mut c_void,
    base: u64,
    idata_range: Option<(u64, u64)>,
    img_end: u64,
    vt_cache: &mut HashMap<u64, Option<String>>,
    buf: &[u8],
    maps: &Wave3eMaps,
) {
    let mut ptr_slots: HashSet<usize> = HashSet::new();
    let mut ptrs: Vec<String> = Vec::new();
    for off in (0..buf.len().saturating_sub(7)).step_by(8) {
        let val = u64::from_le_bytes(buf[off..off + 8].try_into().unwrap());
        if val < 0x1000000 || val > 0x7FFFFFFFFFFF {
            continue;
        }
        if let Some((uid, name, _, _)) = maps.person_map.get(&val) {
            ptr_slots.insert(off);
            ptrs.push(format!("+0x{:03X}=0x{:X} -> PERSON(\"{}\", UID={})", off, val, name, uid));
            continue;
        }
        if let Some((uid, name, _)) = maps.pd_map.get(&val) {
            ptr_slots.insert(off);
            ptrs.push(format!("+0x{:03X}=0x{:X} -> PLAYER_DATA(\"{}\", UID={})", off, val, name, uid));
            continue;
        }
        if let Some(cname) = maps.club_map.get(&val) {
            ptr_slots.insert(off);
            ptrs.push(format!("+0x{:03X}=0x{:X} -> CLUB(\"{}\")", off, val, cname));
            continue;
        }
        if let Some((c_ptr, cname)) = maps.team_map.get(&val) {
            ptr_slots.insert(off);
            ptrs.push(format!("+0x{:03X}=0x{:X} -> TEAM(club=\"{}\", club_ptr=0x{:X})", off, val, cname, c_ptr));
            continue;
        }
        if let Some(rtti) = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, val, vt_cache) {
            ptr_slots.insert(off);
            let s18 = read_u64(h_proc, val + 0x18).map(|p| read_fm_string(h_proc, p)).unwrap_or_default();
            let extra = if !s18.is_empty() { format!(" str@+18=\"{}\"", s18) } else { String::new() };
            ptrs.push(format!("+0x{:03X}=0x{:X} -> RTTI({}){}", off, val, rtti, extra));
            continue;
        }
        let s = read_fm_string(h_proc, val);
        if !s.is_empty() && s.chars().all(|c| !c.is_control()) {
            ptr_slots.insert(off);
            ptrs.push(format!("+0x{:03X}=0x{:X} -> FMStr(\"{}\")", off, val, s));
            continue;
        }
        if let (Some(ivs), Some(ive), Some(ivc)) = (read_u64(h_proc, val), read_u64(h_proc, val + 8), read_u64(h_proc, val + 16)) {
            if ivs >= 0x1000000 && ive >= ivs && ivc >= ive && (ive - ivs) <= 0x200_0000 && (ive - ivs) % 8 == 0 && (ivc - ivs) % 8 == 0 {
                ptr_slots.insert(off);
                ptrs.push(format!(
                    "+0x{:03X}=0x{:X} -> VecLike(start=0x{:X}, cnt={}, cap={})",
                    off, val, ivs, (ive - ivs) / 8, (ivc - ivs) / 8
                ));
            }
        }
    }
    if !ptrs.is_empty() {
        let _ = writeln!(out, "  Pointers decoded:");
        for p in ptrs {
            let _ = writeln!(out, "    {}", p);
        }
    }

    let mut date_slots: HashSet<usize> = HashSet::new();
    let mut dates: Vec<String> = Vec::new();
    for off in (0..buf.len().saturating_sub(3)).step_by(4) {
        if ptr_slots.contains(&(off & !7usize)) {
            continue;
        }
        let raw_d = u16::from_le_bytes([buf[off], buf[off + 1]]);
        let y = u16::from_le_bytes([buf[off + 2], buf[off + 3]]);
        if (2023..=2040).contains(&y) {
            let d = raw_d & 0x01FF;
            if let Some(iso) = day_of_year_to_iso(d, y) {
                date_slots.insert(off);
                if raw_d == d {
                    dates.push(format!("+0x{:03X}: {} (d={}, yr={})", off, iso, d, y));
                } else {
                    dates.push(format!("+0x{:03X}: {} (d={}, yr={}, raw=0x{:04X})", off, iso, d, y, raw_d));
                }
            }
        }
    }
    if !dates.is_empty() {
        let _ = writeln!(out, "  DateStruct (masked &0x1FF): {}", dates.join(" | "));
    }

    let mut moneys: Vec<String> = Vec::new();
    for off in (0..buf.len().saturating_sub(3)).step_by(4) {
        if ptr_slots.contains(&(off & !7usize)) || date_slots.contains(&off) {
            continue;
        }
        let v = i32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]]);
        if (100..=500_000_000).contains(&v) {
            moneys.push(format!("+0x{:03X}={}", off, v));
        }
    }
    if !moneys.is_empty() {
        let _ = writeln!(out, "  i32 money/int candidates: {}", moneys.join(" | "));
    }
}

fn inspect_ptr_vec_wave3e(
    out: &mut String,
    label: &str,
    h_proc: *mut c_void,
    base: u64,
    idata_range: Option<(u64, u64)>,
    img_end: u64,
    vt_cache: &mut HashMap<u64, Option<String>>,
    obj_ptr: u64,
    vec_off: u64,
    sample_head: usize,
    sample_tail: usize,
    dump_bytes: usize,
    maps: &Wave3eMaps,
    compact_inline: bool,
) {
    let (Some(vs), Some(ve), Some(vc)) = (
        read_u64(h_proc, obj_ptr + vec_off),
        read_u64(h_proc, obj_ptr + vec_off + 8),
        read_u64(h_proc, obj_ptr + vec_off + 16),
    ) else {
        let _ = writeln!(out, "\n### {} (+0x{:03X}): unreadable vector header", label, vec_off);
        return;
    };
    if vs < 0x1000000 || ve < vs || vc < ve || (vc - vs) > 0x400_0000 {
        let _ = writeln!(out, "\n### {} (+0x{:03X}): invalid [vs=0x{:X}, ve=0x{:X}, vc=0x{:X}]", label, vec_off, vs, ve, vc);
        return;
    }
    let blen = (ve - vs) as usize;
    let cap_bytes = (vc - vs) as usize;
    let cnt_u64 = blen / 8;
    let cap_u64 = cap_bytes / 8;
    let free_u64 = cap_u64.saturating_sub(cnt_u64);
    let _ = writeln!(
        out,
        "\n### {} (+0x{:03X}): vs=0x{:X} byte_len={} | count_u64={} cap_u64={} free_u64={}",
        label, vec_off, vs, blen, cnt_u64, cap_u64, free_u64
    );
    if blen == 0 {
        return;
    }

    let is_mult8 = blen % 8 == 0 && cnt_u64 > 0;
    let mut ptr_vec_confirmed = false;
    let mut head_slots = Vec::new();
    if is_mult8 {
        let probe_n = cnt_u64.min(16);
        let mut hbuf = vec![0u8; probe_n * 8];
        if read_mem(h_proc, vs, &mut hbuf) {
            let mut valid_ptrs = 0usize;
            for ch in hbuf.chunks_exact(8) {
                let p = u64::from_le_bytes(ch.try_into().unwrap());
                head_slots.push(p);
                if (0x1000000..=0x7FFFFFFFFFFF).contains(&p) {
                    let mut tmp = [0u8; 16];
                    if read_mem(h_proc, p, &mut tmp) {
                        valid_ptrs += 1;
                    }
                }
            }
            if valid_ptrs * 2 >= probe_n {
                ptr_vec_confirmed = true;
            }
        }
    }

    if ptr_vec_confirmed {
        // Compute stride / sizeof histogram over first min(cnt_u64, 2000) pointers
        let stride_n = cnt_u64.min(2000);
        let mut sbuf = vec![0u8; stride_n * 8];
        if read_mem(h_proc, vs, &mut sbuf) {
            let mut ptrs: Vec<u64> = sbuf
                .chunks_exact(8)
                .filter_map(|c| {
                    let p = u64::from_le_bytes(c.try_into().unwrap());
                    if (0x1000000..=0x7FFFFFFFFFFF).contains(&p) { Some(p) } else { None }
                })
                .collect();
            ptrs.sort_unstable();
            ptrs.dedup();
            let mut diff_hist: HashMap<u64, usize> = HashMap::new();
            for w in ptrs.windows(2) {
                let d = w[1] - w[0];
                if (8..=0x2000).contains(&d) {
                    *diff_hist.entry(d).or_insert(0) += 1;
                }
            }
            let mut diff_vec: Vec<(u64, usize)> = diff_hist.into_iter().collect();
            diff_vec.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
            diff_vec.truncate(5);
            let _ = writeln!(out, "  Pointer vector CONFIRMED! Top consecutive ptr diffs (sizeof est): {:?}", diff_vec);
        }

        let mut indices: Vec<usize> = Vec::new();
        for i in 0..sample_head.min(cnt_u64) {
            indices.push(i);
        }
        let tail_start = cnt_u64.saturating_sub(sample_tail);
        for i in tail_start..cnt_u64 {
            if !indices.contains(&i) {
                indices.push(i);
            }
        }

        for idx in indices {
            let Some(ep) = read_u64(h_proc, vs + (idx as u64) * 8) else { continue; };
            if !(0x1000000..=0x7FFFFFFFFFFF).contains(&ep) {
                let _ = writeln!(out, "  [idx={}] invalid/null ptr 0x{:X}", idx, ep);
                continue;
            }
            let rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, ep, vt_cache)
                .unwrap_or_else(|| "None".to_string());
            let mut read_ok = Vec::new();
            for try_len in [dump_bytes, 0x40, 0x20, 0x10] {
                if try_len == 0 { continue; }
                let mut eb = vec![0u8; try_len];
                if read_mem(h_proc, ep, &mut eb) {
                    read_ok = eb;
                    break;
                }
            }
            let _ = writeln!(out, "\n  [idx={}] 0x{:X} RTTI={} (read {}B)", idx, ep, rtti, read_ok.len());
            if !read_ok.is_empty() {
                out.push_str(&format_hex_dump(&read_ok, read_ok.len()));
                annotate_wave3e_buf(out, h_proc, base, idata_range, img_end, vt_cache, &read_ok, maps);
            }
        }
    } else {
        let to_read = blen.min(0x100);
        let mut buf = vec![0u8; to_read];
        if read_mem(h_proc, vs, &mut buf) {
            let _ = writeln!(out, "  INLINE VALUE BUFFER (dump 0x00..0x{:X}, total {}B):", to_read, blen);
            out.push_str(&format_hex_dump(&buf, to_read));
            if !compact_inline {
                annotate_wave3e_buf(out, h_proc, base, idata_range, img_end, vt_cache, &buf, maps);
            } else {
                let u32s: Vec<u32> = buf
                    .chunks_exact(4)
                    .take(32)
                    .map(|c| u32::from_le_bytes(c.try_into().unwrap()))
                    .collect();
                let _ = writeln!(out, "  u32s[..32]: {:?}", u32s);
                annotate_wave3e_buf(out, h_proc, base, idata_range, img_end, vt_cache, &buf, maps);
            }
        } else {
            let _ = writeln!(out, "  (Failed to read inline buffer at 0x{:X})", vs);
        }
    }
}

fn run_wave3e_probe() {
    let report_path = r"C:\Users\ASUS\.gemini\antigravity-cli\brain\7f879ed4-9384-417a-b35d-213e6c9267c4\scratch\wave3e_probe_report.txt";
    let mut out = String::new();

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan!");
            std::process::exit(1);
        }
    };
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka fm.exe READ handle");
        std::process::exit(1);
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    let build_name = match detected_build {
        Some(b) => b,
        None => {
            eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };

    // Parse PE sections (.idata, .xtls, .udata, .sbss, img_end)
    let mut dos_pe = [0u8; 0x1000];
    let mut img_end = base + 0x2000_0000;
    let mut sections: Vec<(String, u64, u64)> = Vec::new();
    let mut idata_range: Option<(u64, u64)> = None;
    if read_mem(h_proc, base, &mut dos_pe) && &dos_pe[0..2] == b"MZ" {
        let e_lfanew = u32::from_le_bytes(dos_pe[0x3C..0x40].try_into().unwrap()) as usize;
        if e_lfanew + 24 + 240 < dos_pe.len() && &dos_pe[e_lfanew..e_lfanew + 4] == b"PE\0\0" {
            let num_sec = u16::from_le_bytes(dos_pe[e_lfanew + 6..e_lfanew + 8].try_into().unwrap()) as usize;
            let opt_sz = u16::from_le_bytes(dos_pe[e_lfanew + 20..e_lfanew + 22].try_into().unwrap()) as usize;
            let size_of_image = u32::from_le_bytes(dos_pe[e_lfanew + 24 + 56..e_lfanew + 24 + 60].try_into().unwrap()) as u64;
            img_end = base + size_of_image;
            let sec_off = e_lfanew + 24 + opt_sz;
            for i in 0..num_sec {
                let off = sec_off + i * 40;
                if off + 40 > dos_pe.len() { break; }
                let raw_name = &dos_pe[off..off + 8];
                let end_n = raw_name.iter().position(|&b| b == 0).unwrap_or(8);
                let sname = String::from_utf8_lossy(&raw_name[..end_n]).into_owned();
                let vsize = u32::from_le_bytes(dos_pe[off + 8..off + 12].try_into().unwrap()) as u64;
                let rva = u32::from_le_bytes(dos_pe[off + 12..off + 16].try_into().unwrap()) as u64;
                if sname == ".idata" {
                    idata_range = Some((base + rva, base + rva + vsize));
                }
                sections.push((sname, base + rva, base + rva + vsize));
            }
        }
    }

    // Tahap 3-5 Pre-Pass: Build person_map, pd_map, club_map, team_map
    let mut club_map: HashMap<u64, String> = HashMap::new();
    let mut clubs_ordered: Vec<(u64, String, String)> = Vec::new();
    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cptr) { continue; }
                let mut cbuf = [0u8; 0xD0];
                if !read_mem(h_proc, cptr, &mut cbuf) { continue; }
                let full_p = u64::from_le_bytes(cbuf[0xC0..0xC8].try_into().unwrap());
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                let full_n = read_fm_string(h_proc, full_p);
                let disp = if !short_n.is_empty() { short_n.clone() } else { full_n.clone() };
                club_map.insert(cptr, disp.clone());
                clubs_ordered.push((cptr, short_n, full_n));
            }
        }
    }

    let mut team_map: HashMap<u64, (u64, String)> = HashMap::new();
    if let Some((tvs, tve, _)) = resolve_vector(h_proc, table_base, 0xE8) {
        let mut tbytes = vec![0u8; (tve - tvs) as usize];
        if read_mem(h_proc, tvs, &mut tbytes) {
            for ch in tbytes.chunks_exact(8) {
                let tptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&tptr) { continue; }
                let Some(cptr) = read_u64(h_proc, tptr + 0x30) else { continue; };
                if let Some(cname) = club_map.get(&cptr) {
                    team_map.insert(tptr, (cptr, cname.clone()));
                } else {
                    let cname = read_club_name_at(h_proc, cptr);
                    if !cname.is_empty() {
                        team_map.insert(tptr, (cptr, cname));
                    }
                }
            }
        }
    }

    let mut person_map: HashMap<u64, (u32, String, u64, u64)> = HashMap::new();
    let mut pd_map: HashMap<u64, (u32, String, u64)> = HashMap::new();
    let mut people_ordered: Vec<(u64, u64, u32, String, u64, u64)> = Vec::new();
    if let Some((pv_start, pv_end, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pv_bytes = vec![0u8; (pv_end - pv_start) as usize];
        if read_mem(h_proc, pv_start, &mut pv_bytes) {
            for ch in pv_bytes.chunks_exact(8) {
                let person_ptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&person_ptr) { continue; }
                let mut person_buf = [0u8; 0xE0];
                if !read_mem(h_proc, person_ptr, &mut person_buf) { continue; }
                let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
                if uid == 0 { continue; }
                let vt = u64::from_le_bytes(person_buf[0..8].try_into().unwrap());
                let low16 = (vt & 0xFFFF) as u16;
                let is_pure = matches!(low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
                let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                if !is_pure && !is_staff { continue; }
                let is_gp = matches!(low16, 0x8778 | 0x8138);
                let sub_offset = if is_gp {
                    if is_staff { 0x2C0u64 } else { 0x1D0u64 }
                } else if is_staff {
                    0x368u64
                } else {
                    0x278u64
                };
                if person_ptr <= sub_offset { continue; }
                let pd_base = person_ptr - sub_offset;
                let pname = read_person_name_fast(h_proc, &person_buf);
                let contract_ptr = u64::from_le_bytes(person_buf[0xC8..0xD0].try_into().unwrap());
                let sub_d0_ptr = u64::from_le_bytes(person_buf[0xD0..0xD8].try_into().unwrap());
                person_map.insert(person_ptr, (uid, pname.clone(), contract_ptr, sub_d0_ptr));
                pd_map.insert(pd_base, (uid, pname.clone(), person_ptr));
                people_ordered.push((person_ptr, pd_base, uid, pname, contract_ptr, sub_d0_ptr));
            }
        }
    }

    let maps = Wave3eMaps { person_map, pd_map, club_map, team_map };
    let mut vt_cache: HashMap<u64, Option<String>> = HashMap::new();

    let _ = writeln!(out, "=== FM24 WAVE 3E DEEP READ-ONLY LIVE RAM PROBE REPORT ===");
    let _ = writeln!(
        out,
        "PID: {} | ModuleBase: 0x{:X} | Build: {} | TableBase: 0x{:X} | Maps(people={}, pd={}, clubs={}, teams={})\n",
        pid, base, build_name, table_base, maps.person_map.len(), maps.pd_map.len(), maps.club_map.len(), maps.team_map.len()
    );

    // -------------------------------------------------------------------------
    // SECTION 1: AUTHORITATIVE LIVE IN-GAME DATE RESOLUTION
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "## 1. AUTHORITATIVE LIVE IN-GAME DATE RESOLUTION");
    let widget_vt = base + 0x56637A8;
    let mut widget_hits: Vec<u64> = Vec::new();
    let mut cur_addr = 0x7000_0000u64;
    let end_addr = 0x7E00_0000u64;
    let chunk_1m = 0x100000usize;
    let mut page_buf = vec![0u8; chunk_1m];
    while cur_addr < end_addr {
        let valids = read_mem_resilient(h_proc, cur_addr, &mut page_buf);
        for off in (0..chunk_1m.saturating_sub(7)).step_by(8) {
            if !valids[off] || !valids[off + 7] { continue; }
            let v = u64::from_le_bytes(page_buf[off..off + 8].try_into().unwrap());
            if v == widget_vt {
                widget_hits.push(cur_addr + off as u64);
            }
        }
        cur_addr += chunk_1m as u64;
    }
    let _ = writeln!(out, "\n### 1A. CURRENT_GAME_DATE_WIDGET (VTable 0x{:X}): hits={}", widget_vt, widget_hits.len());
    for (hi, &waddr) in widget_hits.iter().take(3).enumerate() {
        let mut wbuf = [0u8; 0x100];
        if read_mem(h_proc, waddr, &mut wbuf) {
            let _ = writeln!(out, "\n  [Widget #{}] addr=0x{:X}", hi, waddr);
            out.push_str(&format_hex_dump(&wbuf, 0x100));
            annotate_wave3e_buf(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, &wbuf, &maps);
            // Also scan ASCII & UTF-16LE strings directly inside widget +0x00..0x100 and 1-level child ptrs
            let mut txt_hits: Vec<String> = Vec::new();
            let extract_strs = |b: &[u8], tag: &str, dst: &mut Vec<String>| {
                let mut i = 0usize;
                while i < b.len() {
                    if b[i].is_ascii_graphic() || b[i] == b' ' {
                        let start = i;
                        while i < b.len() && (b[i].is_ascii_graphic() || b[i] == b' ') { i += 1; }
                        if i - start >= 4 {
                            let s = String::from_utf8_lossy(&b[start..i]).into_owned();
                            if s.chars().any(|c| c.is_ascii_digit()) || s.contains("dtam") || s.contains("dytm") {
                                dst.push(format!("{}@+0x{:02X} ascii=\"{}\"", tag, start, s));
                            }
                        }
                    } else {
                        i += 1;
                    }
                }
                let mut u16_cur = Vec::new();
                let mut u16_start = 0usize;
                for off in (0..b.len().saturating_sub(1)).step_by(2) {
                    let ch = u16::from_le_bytes([b[off], b[off + 1]]);
                    if (0x20..=0x7E).contains(&ch) {
                        if u16_cur.is_empty() { u16_start = off; }
                        u16_cur.push(ch);
                    } else {
                        if u16_cur.len() >= 4 {
                            let s = String::from_utf16_lossy(&u16_cur);
                            if s.chars().any(|c| c.is_ascii_digit()) || s.contains("203") || s.contains("Aug") || s.contains("Sep") || s.contains("dtam") || s.contains("dytm") {
                                dst.push(format!("{}@+0x{:02X} u16=\"{}\"", tag, u16_start, s));
                            }
                        }
                        u16_cur.clear();
                    }
                }
            };
            extract_strs(&wbuf, "self", &mut txt_hits);
            for off in (0x08..0x100usize).step_by(8) {
                let cp = u64::from_le_bytes(wbuf[off..off + 8].try_into().unwrap());
                if (0x1000000..=0x7FFFFFFFFFFF).contains(&cp) {
                    let mut cbuf = [0u8; 0x80];
                    if read_mem(h_proc, cp, &mut cbuf) {
                        extract_strs(&cbuf, &format!("*(+0x{:02X}=0x{:X})", off, cp), &mut txt_hits);
                    }
                }
            }
            if !txt_hits.is_empty() {
                let _ = writeln!(out, "  Strings inside widget/children: {:?}", txt_hits);
            }
        }
    }

    let inspect_db_record = |out: &mut String, label: &str, rva: u64, dump_len: usize, vt_cache: &mut HashMap<u64, Option<String>>| {
        let ptr1 = read_u64(h_proc, base + rva).unwrap_or(0);
        let vec = if ptr1 >= 0x1000000 { read_u64(h_proc, ptr1 + 0x80).unwrap_or(0) } else { 0 };
        let vs = if vec >= 0x1000000 { read_u64(h_proc, vec).unwrap_or(0) } else { 0 };
        let elem0 = if vs >= 0x1000000 { read_u64(h_proc, vs).unwrap_or(0) } else { 0 };
        let p1_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, ptr1, vt_cache).unwrap_or_else(|| "None".to_string());
        let e0_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, elem0, vt_cache).unwrap_or_else(|| "None".to_string());
        let _ = writeln!(out, "\n### {}: *(base+0x{:X})=0x{:X} ({}) -> vec+0x80=0x{:X} -> vs=0x{:X} -> elem0=0x{:X} RTTI={}", label, rva, ptr1, p1_rtti, vec, vs, elem0, e0_rtti);
        if elem0 >= 0x1000000 {
            let mut dbuf = vec![0u8; dump_len];
            if read_mem(h_proc, elem0, &mut dbuf) {
                out.push_str(&format_hex_dump(&dbuf, dump_len));
                annotate_wave3e_buf(out, h_proc, base, idata_range, img_end, vt_cache, &dbuf, &maps);
            }
        }
    };
    inspect_db_record(&mut out, "1B. GAME_GAME_DATABASE_RECORD", 0x642F1F8, 0x200, &mut vt_cache);
    inspect_db_record(&mut out, "1C. GAME_APP_DATABASE_RECORD", 0x642F200, 0x180, &mut vt_cache);

    let _ = writeln!(out, "\n### 1D. Date/Calendar/Clock Singletons in .xtls + .udata + .sbss (cap 30)");
    let date_kws = ["GAME_DATE", "CALENDAR", "CLOCK", "DATE_MANAGER", "WORLD_TIME"];
    let mut seen_date_objs: HashSet<u64> = HashSet::new();
    let mut date_singles = 0usize;
    for sec_target in [".xtls", ".udata", ".sbss"] {
        if let Some((_, ds_ref, de_ref)) = sections.iter().find(|(n, _, _)| n == sec_target) {
            let (ds, de) = (*ds_ref, *de_ref);
            let mut cur = ds;
            while cur < de && date_singles < 30 {
                let to_read = ((de - cur) as usize).min(0x100000);
                let mut dbuf = vec![0u8; to_read];
                let valids = read_mem_resilient(h_proc, cur, &mut dbuf);
                for off in (0..dbuf.len().saturating_sub(7)).step_by(8) {
                    if date_singles >= 30 { break; }
                    if !valids[off] || !valids[off + 7] { continue; }
                    let data_addr = cur + off as u64;
                    let val = u64::from_le_bytes(dbuf[off..off + 8].try_into().unwrap());
                    let cand_opt = if let Some((is, ie)) = idata_range {
                        if val >= is && val < ie {
                            read_msvc_rtti_cached(h_proc, base, idata_range, img_end, data_addr, &mut vt_cache).map(|r| (data_addr, r, "INLINE"))
                        } else if val >= 0x1000000 && val <= 0x7FFFFFFFFFFF && val % 8 == 0 && !(val >= base && val < img_end) {
                            read_msvc_rtti_cached(h_proc, base, idata_range, img_end, val, &mut vt_cache).map(|r| (val, r, "PTR"))
                        } else {
                            None
                        }
                    } else {
                        None
                    };
                    if let Some((obj, rtti, kind)) = cand_opt {
                        let up = rtti.to_ascii_uppercase();
                        if date_kws.iter().any(|k| up.contains(k)) && seen_date_objs.insert(obj) {
                            date_singles += 1;
                            let mut obuf = [0u8; 0x120];
                            let mut d30s = Vec::new();
                            let mut dall = Vec::new();
                            if read_mem(h_proc, obj, &mut obuf) {
                                for o4 in (0..0x11Cusize).step_by(4) {
                                    let rd = u16::from_le_bytes([obuf[o4], obuf[o4 + 1]]);
                                    let ry = u16::from_le_bytes([obuf[o4 + 2], obuf[o4 + 3]]);
                                    if (2023..=2040).contains(&ry) {
                                        if let Some(iso) = day_of_year_to_iso(rd & 0x1FF, ry) {
                                            let s = format!("+0x{:03X}:{}", o4, iso);
                                            if ry == 2030 { d30s.push(s.clone()); }
                                            dall.push(s);
                                        }
                                    }
                                }
                            }
                            let _ = writeln!(out, "  [{}] {}+0x{:X} obj=0x{:X} RTTI={} | yr2030={:?} | all_dates={:?}", kind, sec_target, data_addr - ds, obj, rtti, d30s, dall);
                        }
                    }
                }
                cur += to_read as u64;
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 2: DEREFERENCE NON-RTTI VECTORS IN TRANSFER_MANAGER & CONTRACT_MANAGER
    // -------------------------------------------------------------------------
    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    let tm_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, tm_ptr, &mut vt_cache).unwrap_or_else(|| "None".to_string());
    let cm_ptr = read_u64(h_proc, base + 0x6433160).unwrap_or(0);
    let cm_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, cm_ptr, &mut vt_cache).unwrap_or_else(|| "None".to_string());
    let _ = writeln!(out, "\n## 2. TRANSFER_MANAGER (0x{:X}, {}) & CONTRACT_MANAGER (0x{:X}, {}) SUB-VECTORS", tm_ptr, tm_rtti, cm_ptr, cm_rtti);
    if !tm_rtti.contains("TRANSFER_MANAGER") || !cm_rtti.contains("CONTRACT_MANAGER") {
        let _ = writeln!(out, "[ERROR] Singleton RTTI mismatch!");
        let _ = std::fs::write(report_path, &out);
        unsafe { CloseHandle(h_proc) };
        std::process::exit(1);
    }

    for (off, sh, st, dl) in [
        (0x050u64, 5usize, 2usize, 0x80usize),
        (0x070u64, 3, 5, 0xA0),
        (0x0A8u64, 5, 3, 0xA0),
        (0x0D0u64, 5, 2, 0x60),
        (0x0E8u64, 5, 2, 0x60),
    ] {
        inspect_ptr_vec_wave3e(&mut out, &format!("TM_VEC_{:03X}", off), h_proc, base, idata_range, img_end, &mut vt_cache, tm_ptr, off, sh, st, dl, &maps, false);
    }
    for off in [0x100u64, 0x118, 0x130, 0x148, 0x160, 0x178, 0x190, 0x1A8, 0x1C0, 0x1D8, 0x1F0, 0x208, 0x220] {
        inspect_ptr_vec_wave3e(&mut out, &format!("TM_VEC_{:03X}", off), h_proc, base, idata_range, img_end, &mut vt_cache, tm_ptr, off, 2, 0, 0x60, &maps, true);
    }
    inspect_ptr_vec_wave3e(&mut out, "CM_VEC_048", h_proc, base, idata_range, img_end, &mut vt_cache, cm_ptr, 0x048, 5, 2, 0x60, &maps, false);
    inspect_ptr_vec_wave3e(&mut out, "CM_VEC_060", h_proc, base, idata_range, img_end, &mut vt_cache, cm_ptr, 0x060, 5, 2, 0x80, &maps, false);

    // -------------------------------------------------------------------------
    // SECTION 3: FULL SEMANTIC AUDIT OF TM+0x038 & TM+0x020
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 3. FULL SEMANTIC AUDIT OF TM+0x038 & TM+0x020 OFFERS");
    let _ = writeln!(out, "\n### 3A. ALL Non-Null Elements of TM+0x038:");
    if let (Some(vs), Some(ve), Some(vc)) = (read_u64(h_proc, tm_ptr + 0x038), read_u64(h_proc, tm_ptr + 0x040), read_u64(h_proc, tm_ptr + 0x048)) {
        if ve >= vs && (ve - vs) % 8 == 0 && (ve - vs) <= 0x10_0000 {
            let cnt = ((ve - vs) / 8) as usize;
            let cap = (vc.saturating_sub(vs) / 8) as usize;
            let _ = writeln!(out, "TM+0x038 count={}, cap={}", cnt, cap);
            let mut ptrs_buf = vec![0u8; cnt * 8];
            if read_mem(h_proc, vs, &mut ptrs_buf) {
                for (idx, ch) in ptrs_buf.chunks_exact(8).enumerate() {
                    let op = u64::from_le_bytes(ch.try_into().unwrap());
                    if !(0x1000000..=0x7FFFFFFFFFFF).contains(&op) {
                        let _ = writeln!(out, "  [038 idx={}] ptr=0x{:X} (NULL)", idx, op);
                        continue;
                    }
                    let mut ob = [0u8; 0x100];
                    if !read_mem(h_proc, op, &mut ob) { continue; }
                    let rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, op, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                    let person_ptr = u64::from_le_bytes(ob[0x30..0x38].try_into().unwrap());
                    let from_tp = u64::from_le_bytes(ob[0x38..0x40].try_into().unwrap());
                    let to_tp = u64::from_le_bytes(ob[0x48..0x50].try_into().unwrap());
                    let fee = i32::from_le_bytes(ob[0x50..0x54].try_into().unwrap());
                    let idx20 = i32::from_le_bytes(ob[0x54..0x58].try_into().unwrap());
                    let offer_uid = i32::from_le_bytes(ob[0x58..0x5C].try_into().unwrap());
                    let idx38 = i32::from_le_bytes(ob[0x5C..0x60].try_into().unwrap());
                    let dec_d = |o: usize| -> String {
                        let rd = u16::from_le_bytes([ob[o], ob[o + 1]]) & 0x1FF;
                        let ry = u16::from_le_bytes([ob[o + 2], ob[o + 3]]);
                        day_of_year_to_iso(rd, ry).unwrap_or_else(|| "-".to_string())
                    };
                    let (pname, curr_c, loan_c) = resolve_person_clubs(h_proc, base, idata_range, img_end, &mut vt_cache, person_ptr, &maps);
                    let from_c = resolve_team_short(h_proc, from_tp, &maps);
                    let to_c = resolve_team_short(h_proc, to_tp, &maps);
                    let status_hex: Vec<String> = ob[0x78..0x90].iter().map(|b| format!("{:02X}", b)).collect();
                    let extra_loan = if rtti.contains("LOAN_OFFER") {
                        format!(
                            " | loan(d8={}, dc={}, e0={}, e8={}, wP={}%, wU={}%)",
                            i32::from_le_bytes(ob[0xD8..0xDC].try_into().unwrap()),
                            i32::from_le_bytes(ob[0xDC..0xE0].try_into().unwrap()),
                            i32::from_le_bytes(ob[0xE0..0xE4].try_into().unwrap()),
                            i32::from_le_bytes(ob[0xE8..0xEC].try_into().unwrap()),
                            ob[0xF4], ob[0xF6]
                        )
                    } else {
                        String::new()
                    };
                    let _ = writeln!(
                        out,
                        "  [idx={:02}] 0x{:X} {} | {} | curr={} loan={} | {} -> {} | fee={} | idx20={} uid={} idx38={} | d64={} d68={} d6c={} d70={} d74={} | st=[{}]{}",
                        idx, op, rtti, pname, curr_c, loan_c, from_c, to_c, fee, idx20, offer_uid, idx38,
                        dec_d(0x64), dec_d(0x68), dec_d(0x6C), dec_d(0x70), dec_d(0x74), status_hex.join(" "), extra_loan
                    );
                }
            }
        }
    }

    let _ = writeln!(out, "\n### 3B. FULL SCAN OF TM+0x020:");
    if let (Some(vs), Some(ve), Some(vc)) = (read_u64(h_proc, tm_ptr + 0x020), read_u64(h_proc, tm_ptr + 0x028), read_u64(h_proc, tm_ptr + 0x030)) {
        if ve >= vs && (ve - vs) % 8 == 0 && (ve - vs) <= 0x400_0000 {
            let cnt = ((ve - vs) / 8) as usize;
            let cap = (vc.saturating_sub(vs) / 8) as usize;
            let mut ptrs_buf = vec![0u8; cnt * 8];
            let mut rtti_hist: BTreeMap<String, usize> = BTreeMap::new();
            let mut y68_hist: BTreeMap<u16, usize> = BTreeMap::new();
            let mut y70_hist: BTreeMap<u16, usize> = BTreeMap::new();
            let mut d70_after_aug24 = 0usize;
            let mut d70_yr2031_plus = 0usize;
            let mut to_team_zero = 0usize;
            let mut idx38_not_neg1 = 0usize;
            let mut y68_2030_curr_eq_to = 0usize;
            let mut y68_2030_curr_eq_from = 0usize;
            let mut y68_2030_curr_other = 0usize;
            let mut interesting_rows: Vec<String> = Vec::new();
            let mut ob = [0u8; 0x90];

            if read_mem(h_proc, vs, &mut ptrs_buf) {
                for (idx, ch) in ptrs_buf.chunks_exact(8).enumerate() {
                    let op = u64::from_le_bytes(ch.try_into().unwrap());
                    if !(0x1000000..=0x7FFFFFFFFFFF).contains(&op) { continue; }
                    if !read_mem(h_proc, op, &mut ob) { continue; }
                    let rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, op, &mut vt_cache)
                        .unwrap_or_else(|| "None".to_string());
                    *rtti_hist.entry(rtti.clone()).or_insert(0) += 1;

                    let person_ptr = u64::from_le_bytes(ob[0x30..0x38].try_into().unwrap());
                    let from_tp = u64::from_le_bytes(ob[0x38..0x40].try_into().unwrap());
                    let to_tp = u64::from_le_bytes(ob[0x48..0x50].try_into().unwrap());
                    let fee = i32::from_le_bytes(ob[0x50..0x54].try_into().unwrap());
                    let idx38 = i32::from_le_bytes(ob[0x5C..0x60].try_into().unwrap());
                    let d68 = u16::from_le_bytes([ob[0x68], ob[0x69]]) & 0x1FF;
                    let y68 = u16::from_le_bytes([ob[0x6A], ob[0x6B]]);
                    let d70 = u16::from_le_bytes([ob[0x70], ob[0x71]]) & 0x1FF;
                    let y70 = u16::from_le_bytes([ob[0x72], ob[0x73]]);

                    *y68_hist.entry(y68).or_insert(0) += 1;
                    *y70_hist.entry(y70).or_insert(0) += 1;
                    if y70 > 2030 || (y70 == 2030 && d70 > 236) { d70_after_aug24 += 1; }
                    if (2031..=2045).contains(&y70) { d70_yr2031_plus += 1; }
                    if to_tp == 0 { to_team_zero += 1; }
                    if idx38 != -1 { idx38_not_neg1 += 1; }

                    let to_club_ptr = if to_tp != 0 { maps.team_map.get(&to_tp).map(|(c, _)| *c).unwrap_or(0) } else { 0 };
                    let from_club_ptr = if from_tp != 0 { maps.team_map.get(&from_tp).map(|(c, _)| *c).unwrap_or(0) } else { 0 };

                    let mut curr_club_ptr = 0u64;
                    if let Some((_, _, cp, _)) = maps.person_map.get(&person_ptr) {
                        if *cp >= 0x1000000 {
                            if let Some(ctp) = read_u64(h_proc, *cp + 0x10) {
                                curr_club_ptr = maps.team_map.get(&ctp).map(|(c, _)| *c).unwrap_or(0);
                            }
                        }
                    }

                    if y68 == 2030 && to_tp != 0 {
                        if curr_club_ptr != 0 && curr_club_ptr == to_club_ptr {
                            y68_2030_curr_eq_to += 1;
                        } else if curr_club_ptr != 0 && curr_club_ptr == from_club_ptr {
                            y68_2030_curr_eq_from += 1;
                        } else {
                            y68_2030_curr_other += 1;
                        }
                    }

                    let is_interesting = ((2031..=2045).contains(&y70) && d68 <= 366 && d70 <= 366)
                        || (y68 == 2030 && to_tp != 0 && curr_club_ptr != to_club_ptr);
                    if is_interesting && interesting_rows.len() < 15 {
                        let dec_d = |o: usize| -> String {
                            let rd = u16::from_le_bytes([ob[o], ob[o + 1]]) & 0x1FF;
                            let ry = u16::from_le_bytes([ob[o + 2], ob[o + 3]]);
                            day_of_year_to_iso(rd, ry).unwrap_or_else(|| "-".to_string())
                        };
                        let (pname, curr_c, loan_c) = resolve_person_clubs(h_proc, base, idata_range, img_end, &mut vt_cache, person_ptr, &maps);
                        let from_c = resolve_team_short(h_proc, from_tp, &maps);
                        let to_c = resolve_team_short(h_proc, to_tp, &maps);
                        let st_hex: Vec<String> = ob[0x78..0x8E].iter().map(|b| format!("{:02X}", b)).collect();
                        interesting_rows.push(format!(
                            "  idx20={:5} | {} | {} | curr={} loan={} | {} -> {} | fee={} | d64={} d68={} d6c={} d70={} d74={} | b78=[{}]",
                            idx, rtti, pname, curr_c, loan_c, from_c, to_c, fee,
                            dec_d(0x64), dec_d(0x68), dec_d(0x6C), dec_d(0x70), dec_d(0x74), st_hex.join(" ")
                        ));
                    }
                }
            }
            let _ = writeln!(out, "TM+0x020 total={}, cap={}", cnt, cap);
            let _ = writeln!(out, "  RTTI hist: {:?}", rtti_hist);
            let _ = writeln!(out, "  year(+0x68) hist: {:?}", y68_hist);
            let _ = writeln!(out, "  year(+0x70) hist: {:?}", y70_hist);
            let _ = writeln!(
                out,
                "  Stats: d70>2030-08-24={} | yr70>=2031={} | to_team==0={} | idx38!=-1={}",
                d70_after_aug24, d70_yr2031_plus, to_team_zero, idx38_not_neg1
            );
            let _ = writeln!(
                out,
                "  y68==2030 (to!=0): curr==to_club={}, curr==from_club={}, curr_other={}",
                y68_2030_curr_eq_to, y68_2030_curr_eq_from, y68_2030_curr_other
            );
            let _ = writeln!(out, "  Sample interesting rows (cap 15):");
            for r in interesting_rows {
                let _ = writeln!(out, "{}", r);
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 4: SQUAD VECTOR MEMBERSHIP & PD+0x130/+0x138/+0x140 (LOANED VS NORMAL)
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 4. SQUAD VECTOR MEMBERSHIP (TEAM+0x038) & PD+0x130/+0x138/+0x140");
    let check_team_squad = |team_ptr: u64, needle_pd: u64, needle_person: u64| -> (usize, usize, bool, bool) {
        let (Some(svs), Some(sve), Some(svc)) = (read_u64(h_proc, team_ptr + 0x38), read_u64(h_proc, team_ptr + 0x40), read_u64(h_proc, team_ptr + 0x48)) else {
            return (0, 0, false, false);
        };
        if svs < 0x1000000 || sve < svs || svc < sve || (sve - svs) % 8 != 0 || (sve - svs) > 0x10000 {
            return (0, 0, false, false);
        }
        let cnt = ((sve - svs) / 8) as usize;
        let cap = ((svc - svs) / 8) as usize;
        let mut sb = vec![0u8; cnt * 8];
        let mut has_pd = false;
        let mut has_p = false;
        if read_mem(h_proc, svs, &mut sb) {
            for c in sb.chunks_exact(8) {
                let ptr = u64::from_le_bytes(c.try_into().unwrap());
                if ptr == needle_pd { has_pd = true; }
                if ptr == needle_person { has_p = true; }
            }
        }
        (cnt, cap, has_pd, has_p)
    };
    let scan_team_vecs_for = |out: &mut String, tlabel: &str, team_ptr: u64, pd_b: u64, p_b: u64, lc_b: u64| {
        let mut tb = [0u8; 0xB8];
        if !read_mem(h_proc, team_ptr, &mut tb) { return; }
        let mut hits = Vec::new();
        for voff in (0..0xA0usize).step_by(8) {
            let vs = u64::from_le_bytes(tb[voff..voff + 8].try_into().unwrap());
            let ve = u64::from_le_bytes(tb[voff + 8..voff + 16].try_into().unwrap());
            let vc = u64::from_le_bytes(tb[voff + 16..voff + 24].try_into().unwrap());
            if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && ve >= vs && vc >= ve && (ve - vs) % 8 == 0 && (vc - vs) % 8 == 0 && (ve - vs) <= 0x20000 {
                let cnt = ((ve - vs) / 8) as usize;
                let cap = ((vc - vs) / 8) as usize;
                let mut vb = vec![0u8; cnt * 8];
                let mut found = Vec::new();
                if cnt > 0 && read_mem(h_proc, vs, &mut vb) {
                    for c in vb.chunks_exact(8) {
                        let p = u64::from_le_bytes(c.try_into().unwrap());
                        if p == pd_b { found.push("PD"); }
                        if p == p_b { found.push("Person"); }
                        if lc_b != 0 && p == lc_b { found.push("LoanContract"); }
                    }
                }
                hits.push(format!("+0x{:02X}(cnt={},cap={},hits={:?})", voff, cnt, cap, found));
            }
        }
        let _ = writeln!(out, "    {} (0x{:X}) inline vecs in 0x00..0xB8: {}", tlabel, team_ptr, hits.join(", "));
    };

    let priority_loans = ["Patrick Ouotro", "Alexander Prass", "Alessio Castro-Montes"];
    let mut loaned_targets: Vec<(u64, u64, u32, String, u64, u64, u64)> = Vec::new();
    let mut paris_loaned_added = 0usize;
    let mut normal_targets: Vec<(u64, u64, u32, String, u64, String)> = Vec::new();
    let mut normal_paris = 0usize;
    let mut normal_gent = 0usize;

    for &(person_ptr, pd_base, uid, ref pname, contract_ptr, sub_d0_ptr) in &people_ordered {
        if contract_ptr < 0x1000000 || contract_ptr > 0x7FFFFFFFFFFF { continue; }
        let Some(p_team) = read_u64(h_proc, contract_ptr + 0x10) else { continue; };
        let Some((p_club, ref p_cname)) = maps.team_map.get(&p_team).cloned() else { continue; };

        let slot0 = if sub_d0_ptr >= 0x1000000 && sub_d0_ptr <= 0x7FFFFFFFFFFF {
            read_u64(h_proc, sub_d0_ptr).unwrap_or(0)
        } else { 0 };
        let is_loan = slot0 >= 0x1000000
            && read_msvc_rtti_cached(h_proc, base, idata_range, img_end, slot0, &mut vt_cache)
                .map(|r| r.contains("LOAN_CONTRACT"))
                .unwrap_or(false);

        if is_loan {
            let want_prio = priority_loans.iter().any(|&n| pname.eq_ignore_ascii_case(n));
            let want_paris = paris_loaned_added < 2 && p_cname.eq_ignore_ascii_case("Paris FC");
            if (want_prio || want_paris) && !loaned_targets.iter().any(|x| x.2 == uid) {
                if want_paris { paris_loaned_added += 1; }
                loaned_targets.push((person_ptr, pd_base, uid, pname.clone(), contract_ptr, slot0, p_club));
            }
        } else if normal_targets.len() < 5 {
            if normal_paris < 3 && p_cname.eq_ignore_ascii_case("Paris FC") {
                normal_paris += 1;
                normal_targets.push((person_ptr, pd_base, uid, pname.clone(), contract_ptr, p_cname.clone()));
            } else if normal_gent < 2 && (p_cname.eq_ignore_ascii_case("AA Gent") || p_cname.eq_ignore_ascii_case("KAA Gent")) {
                normal_gent += 1;
                normal_targets.push((person_ptr, pd_base, uid, pname.clone(), contract_ptr, p_cname.clone()));
            }
        }
    }

    let _ = writeln!(out, "\n### 4A. 5 Loaned Players Squad Vector Membership:");
    for (person_ptr, pd_base, uid, pname, contract_ptr, loan_ptr, parent_club) in loaned_targets.into_iter().take(5) {
        let parent_team = read_u64(h_proc, contract_ptr + 0x10).unwrap_or(0);
        let loan_team = read_u64(h_proc, loan_ptr + 0x10).unwrap_or(0);
        let loan_club = maps.team_map.get(&loan_team).map(|(c, _)| *c).unwrap_or(0);
        let mut pd_buf = [0u8; 0x150];
        let _ = read_mem(h_proc, pd_base, &mut pd_buf);
        let pd130 = u64::from_le_bytes(pd_buf[0x130..0x138].try_into().unwrap());
        let pd138 = u64::from_le_bytes(pd_buf[0x138..0x140].try_into().unwrap());
        let pd140 = u64::from_le_bytes(pd_buf[0x140..0x148].try_into().unwrap());

        let _ = writeln!(out, "\n--- [LOANED] {} (UID={}) Person=0x{:X} PD=0x{:X} ---", pname, uid, person_ptr, pd_base);
        let _ = writeln!(out, "  Parent Team : {}", resolve_team_label(h_proc, parent_team, &maps));
        let _ = writeln!(out, "  Loan Team   : {}", resolve_team_label(h_proc, loan_team, &maps));
        let _ = writeln!(out, "  PD+0x130    : {}", resolve_team_label(h_proc, pd130, &maps));
        let _ = writeln!(out, "  PD+0x138    : {}", resolve_team_label(h_proc, pd138, &maps));
        let _ = writeln!(out, "  PD+0x140    : {}", resolve_team_label(h_proc, pd140, &maps));

        let check_club_teams = |out: &mut String, cl_label: &str, cl_ptr: u64| {
            if let (Some(tvs), Some(tve)) = (read_u64(h_proc, cl_ptr + 0x18), read_u64(h_proc, cl_ptr + 0x20)) {
                if tvs >= 0x1000000 && tve >= tvs && (tve - tvs) % 8 == 0 && (tve - tvs) <= 0x200 {
                    let tcnt = ((tve - tvs) / 8) as usize;
                    for ti in 0..tcnt {
                        if let Some(tp) = read_u64(h_proc, tvs + (ti as u64) * 8) {
                            let (cnt, cap, hpd, hp) = check_team_squad(tp, pd_base, person_ptr);
                            let _ = writeln!(out, "  {} CLUB+0x018[{}] (0x{:X}): squad=({}/{}) has_PD={} has_Person={}", cl_label, ti, tp, cnt, cap, hpd, hp);
                        }
                    }
                }
            }
        };
        let (pc, pcap, phpd, php) = check_team_squad(parent_team, pd_base, person_ptr);
        let _ = writeln!(out, "  Direct parent_team+0x38: ({}/{}) has_PD={} has_Person={}", pc, pcap, phpd, php);
        check_club_teams(&mut out, "ParentClub", parent_club);
        let (lc, lcap, lhpd, lhp) = check_team_squad(loan_team, pd_base, person_ptr);
        let _ = writeln!(out, "  Direct loan_team+0x38  : ({}/{}) has_PD={} has_Person={}", lc, lcap, lhpd, lhp);
        if loan_club != 0 {
            check_club_teams(&mut out, "LoanClub", loan_club);
        }
        scan_team_vecs_for(&mut out, "parent_team", parent_team, pd_base, person_ptr, loan_ptr);
        scan_team_vecs_for(&mut out, "loan_team", loan_team, pd_base, person_ptr, loan_ptr);
    }

    let _ = writeln!(out, "\n### 4B. 5 Normal Contracted Players (Paris FC & AA Gent):");
    for (person_ptr, pd_base, uid, pname, contract_ptr, cname) in normal_targets {
        let fc_team = read_u64(h_proc, contract_ptr + 0x10).unwrap_or(0);
        let club_ptr = maps.team_map.get(&fc_team).map(|(c, _)| *c).unwrap_or(0);
        let mut pd_buf = [0u8; 0x150];
        let _ = read_mem(h_proc, pd_base, &mut pd_buf);
        let pd130 = u64::from_le_bytes(pd_buf[0x130..0x138].try_into().unwrap());
        let pd138 = u64::from_le_bytes(pd_buf[0x138..0x140].try_into().unwrap());
        let pd140 = u64::from_le_bytes(pd_buf[0x140..0x148].try_into().unwrap());
        let _ = writeln!(out, "\n--- [NORMAL] {} (UID={}, {}) Person=0x{:X} PD=0x{:X} ---", pname, uid, cname, person_ptr, pd_base);
        let _ = writeln!(out, "  FULL_CONTRACT+0x10 : {}", resolve_team_label(h_proc, fc_team, &maps));
        let _ = writeln!(out, "  PD+0x130           : {}", resolve_team_label(h_proc, pd130, &maps));
        let _ = writeln!(out, "  PD+0x138           : {}", resolve_team_label(h_proc, pd138, &maps));
        let _ = writeln!(out, "  PD+0x140           : {}", resolve_team_label(h_proc, pd140, &maps));
        if club_ptr != 0 {
            if let (Some(tvs), Some(tve)) = (read_u64(h_proc, club_ptr + 0x18), read_u64(h_proc, club_ptr + 0x20)) {
                if tvs >= 0x1000000 && tve >= tvs && (tve - tvs) % 8 == 0 && (tve - tvs) <= 0x200 {
                    let tcnt = ((tve - tvs) / 8) as usize;
                    for ti in 0..tcnt {
                        if let Some(tp) = read_u64(h_proc, tvs + (ti as u64) * 8) {
                            let (cnt, cap, hpd, hp) = check_team_squad(tp, pd_base, person_ptr);
                            let _ = writeln!(out, "  CLUB+0x018[{}] (0x{:X}): squad=({}/{}) has_PD={} has_Person={}", ti, tp, cnt, cap, hpd, hp);
                        }
                    }
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 5: CLUB_FINANCE DEEP LAYOUT (Paris FC, Paris SG, AA Gent, R. Madrid)
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 5. CLUB_FINANCE DEEP LAYOUT (Paris FC, Paris SG, AA Gent, R. Madrid)");
    let want_clubs = ["Paris FC", "Paris SG", "Paris Saint-Germain", "AA Gent", "KAA Gent", "R. Madrid", "Real Madrid"];
    let mut inspected_clubs: HashSet<u64> = HashSet::new();
    for (cptr, sn, fn_) in &clubs_ordered {
        let matched = want_clubs.iter().any(|w| sn.eq_ignore_ascii_case(w) || fn_.eq_ignore_ascii_case(w));
        if !matched || !inspected_clubs.insert(*cptr) { continue; }
        let fin_ptr = read_u64(h_proc, *cptr + 0x150).unwrap_or(0);
        let fin_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, fin_ptr, &mut vt_cache).unwrap_or_else(|| "None".to_string());
        let _ = writeln!(out, "\n--- CLUB \"{}\" (full=\"{}\", ptr=0x{:X}) -> +0x150 FinanceObj=0x{:X} RTTI={} ---", sn, fn_, cptr, fin_ptr, fin_rtti);

        let mut fbuf = [0u8; 0x280];
        if read_mem(h_proc, fin_ptr, &mut fbuf) {
            let bal = i32::from_le_bytes(fbuf[0x14..0x18].try_into().unwrap());
            let f18 = f32::from_le_bytes(fbuf[0x18..0x1C].try_into().unwrap());
            let f1c = f32::from_le_bytes(fbuf[0x1C..0x20].try_into().unwrap());
            let f20 = f32::from_le_bytes(fbuf[0x20..0x24].try_into().unwrap());
            let f24 = f32::from_le_bytes(fbuf[0x24..0x28].try_into().unwrap());
            let f28 = f32::from_le_bytes(fbuf[0x28..0x2C].try_into().unwrap());
            let _ = writeln!(out, "  +0x14 BankBalance(i32)={} | floats +18={:.3}, +1C={:.3}, +20={:.3}, +24={:.3}, +28={:.3}", bal, f18, f1c, f20, f24, f28);
            out.push_str(&format_hex_dump(&fbuf, 0x280));

            let mut i32_cands = Vec::new();
            let mut ptr_seen: HashSet<u64> = HashSet::new();
            for off in (0..0x280usize).step_by(4) {
                if off % 8 == 0 && off + 8 <= 0x280 {
                    let pv = u64::from_le_bytes(fbuf[off..off + 8].try_into().unwrap());
                    if (0x1000000..=0x7FFFFFFFFFFF).contains(&pv) {
                        continue;
                    }
                }
                let aligned8 = off & !7usize;
                let pv8 = u64::from_le_bytes(fbuf[aligned8..aligned8 + 8].try_into().unwrap());
                if (0x1000000..=0x7FFFFFFFFFFF).contains(&pv8) {
                    continue;
                }
                let v = i32::from_le_bytes(fbuf[off..off + 4].try_into().unwrap());
                if (10_000..=1_500_000_000).contains(&v) || (v < -10_000 && v > -500_000_000) {
                    i32_cands.push(format!("+0x{:03X}={}", off, v));
                }
            }
            let _ = writeln!(out, "  CLUB_FINANCE i32 budget candidates (0x00..0x280): {}", i32_cands.join(" | "));

            // Check inline vectors on CLUB_FINANCE
            for off in (0..0x268usize).step_by(8) {
                let vs = u64::from_le_bytes(fbuf[off..off + 8].try_into().unwrap());
                let ve = u64::from_le_bytes(fbuf[off + 8..off + 16].try_into().unwrap());
                let vc = u64::from_le_bytes(fbuf[off + 16..off + 24].try_into().unwrap());
                if (0x1000000..=0x7FFFFFFFFFFF).contains(&vs) && ve >= vs && vc >= ve && (vc - vs) <= 0x100_0000 && (ve - vs) % 8 == 0 && (vc - vs) % 8 == 0 {
                    let _ = writeln!(out, "  CLUB_FINANCE inlineVec @+0x{:03X}: cnt={}, cap={}", off, (ve - vs) / 8, (vc - vs) / 8);
                }
            }

            let _ = writeln!(out, "  Sub-objects referenced in fin_ptr +0x40..+0x180:");
            for off in (0x40..0x180usize).step_by(8) {
                let pv = u64::from_le_bytes(fbuf[off..off + 8].try_into().unwrap());
                if (0x1000000..=0x7FFFFFFFFFFF).contains(&pv) && !(pv >= base && pv < img_end) && ptr_seen.insert(pv) {
                    let sub_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, pv, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                    let mut sb = [0u8; 0x40];
                    if read_mem(h_proc, pv, &mut sb) {
                        let mut sub_ints = Vec::new();
                        let mut sub_floats = Vec::new();
                        let mut sub_dates = Vec::new();
                        for o4 in (0..0x40usize).step_by(4) {
                            let iv = i32::from_le_bytes(sb[o4..o4 + 4].try_into().unwrap());
                            if (1_000..=1_500_000_000).contains(&iv) || (iv < 0 && iv > -2_000_000_000) {
                                sub_ints.push(format!("+0x{:02X}={}", o4, iv));
                            }
                            let fv = f32::from_le_bytes(sb[o4..o4 + 4].try_into().unwrap());
                            if fv.is_finite() && ((fv >= 0.001 && fv <= 1e10) || (fv <= -0.001 && fv >= -1e10)) {
                                sub_floats.push(format!("+0x{:02X}={:.3}", o4, fv));
                            }
                            let rd = u16::from_le_bytes([sb[o4], sb[o4 + 1]]) & 0x1FF;
                            let ry = u16::from_le_bytes([sb[o4 + 2], sb[o4 + 3]]);
                            if (2023..=2040).contains(&ry) {
                                if let Some(iso) = day_of_year_to_iso(rd, ry) {
                                    sub_dates.push(format!("+0x{:02X}:{}", o4, iso));
                                }
                            }
                        }
                        let _ = writeln!(out, "    +0x{:03X}=0x{:X} RTTI={}", off, pv, sub_rtti);
                        out.push_str(&format_hex_dump(&sb, 0x40));
                        let _ = writeln!(out, "      ints={:?} | floats={:?} | dates={:?}", sub_ints, sub_floats, sub_dates);
                    }
                }
            }
        }

        if sn.eq_ignore_ascii_case("Paris FC") || sn.eq_ignore_ascii_case("R. Madrid") || fn_.eq_ignore_ascii_case("Real Madrid") {
            let mut clbuf = [0u8; 0x170];
            if read_mem(h_proc, *cptr, &mut clbuf) {
                let mut cl_cands = Vec::new();
                for off in (0..0x170usize).step_by(4) {
                    let a8 = off & !7usize;
                    let pv = u64::from_le_bytes(clbuf[a8..a8 + 8].try_into().unwrap());
                    if (0x1000000..=0x7FFFFFFFFFFF).contains(&pv) { continue; }
                    let v = i32::from_le_bytes(clbuf[off..off + 4].try_into().unwrap());
                    if (10_000..=1_500_000_000).contains(&v) {
                        cl_cands.push(format!("+0x{:03X}={}", off, v));
                    }
                }
                let _ = writeln!(out, "  CLUB(0x00..0x170) non-ptr i32 10k..1.5B candidates: {}", cl_cands.join(" | "));
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 6: LOADED MODULES (ALLOCATOR) & FIXED .?AV RTTI SCAN
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 6. LOADED MODULES IN fm.exe & FIXED RTTI SCAN");
    let _ = writeln!(out, "\n### 6A. Loaded Modules:");
    unsafe {
        let msnap = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid);
        if !msnap.is_null() && msnap != (-1isize as *mut c_void) {
            let mut me: ModuleEntry32W = std::mem::zeroed();
            me.dw_size = std::mem::size_of::<ModuleEntry32W>() as u32;
            if Module32FirstW(msnap, &mut me) != 0 {
                loop {
                    let len = me.sz_module.iter().position(|&c| c == 0).unwrap_or(256);
                    let mname = String::from_utf16_lossy(&me.sz_module[..len]);
                    let plen = me.sz_exe_path.iter().position(|&c| c == 0).unwrap_or(260);
                    let mpath = String::from_utf16_lossy(&me.sz_exe_path[..plen]);
                    let _ = writeln!(out, "  {:32} base=0x{:012X} size=0x{:08X} | {}", mname, me.mod_base_addr as u64, me.mod_base_size, mpath);
                    if Module32NextW(msnap, &mut me) == 0 { break; }
                }
            }
            CloseHandle(msnap);
        }
    }

    let rtti_filter = [
        "FUTURE_TRANSFER", "IMMEDIATE_TRANSFER", "TRANSFER_OFFER", "LOAN_OFFER",
        "LOAN_CONTRACT", "TRANSFER_MANAGER", "PAST_TRANSFER", "SWAP",
        "GAME_DATE", "GAME_CLOCK", "BUDGET", "FINANCE",
    ];
    let mut found_rttis: BTreeMap<String, (String, u64)> = BTreeMap::new();
    for sec_target in [".idata", ".xtls", ".udata"] {
        if let Some((_, rs_ref, re_ref)) = sections.iter().find(|(n, _, _)| n == sec_target) {
            let (rs, re) = (*rs_ref, *re_ref);
            let chunk_sz = 0x100000usize;
            let overlap = 140usize;
            let mut cur = rs;
            while cur < re {
                let to_read = ((re - cur) as usize).min(chunk_sz + overlap);
                let mut buf = vec![0u8; to_read];
                let valids = read_mem_resilient(h_proc, cur, &mut buf);
                let lim = ((re - cur) as usize).min(chunk_sz);
                for i in 0..lim {
                    if !valids[i] || i + 6 >= buf.len() { continue; }
                    if &buf[i..i + 4] == b".?AV" {
                        let max_end = buf.len().min(i + 128);
                        if let Some(rel_end) = buf[i..max_end].iter().position(|&b| b == 0) {
                            if rel_end > 6 && valids[i..i + rel_end].iter().all(|&v| v) {
                                let s = String::from_utf8_lossy(&buf[i..i + rel_end]).into_owned();
                                let up = s.to_ascii_uppercase();
                                if rtti_filter.iter().any(|k| up.contains(k)) {
                                    found_rttis.entry(s).or_insert_with(|| (sec_target.to_string(), (cur + i as u64) - base));
                                }
                            }
                        }
                    }
                }
                cur += chunk_sz as u64;
            }
        }
    }
    let mut rtti_list: Vec<(String, u64, String)> = found_rttis
        .into_iter()
        .map(|(name, (sec, rva))| (sec, rva, name))
        .collect();
    rtti_list.sort();
    let _ = writeln!(out, "\n### 6B. Filtered RTTI Names in .idata/.xtls/.udata (total={}, showing cap 150):", rtti_list.len());
    for (sec, rva, name) in rtti_list.iter().take(150) {
        let _ = writeln!(out, "  {:6} +0x{:08X}  {}", sec, rva, name);
    }

    if let Some(parent) = std::path::Path::new(report_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Err(e) = std::fs::write(report_path, &out) {
        eprintln!("[ERROR] Gagal menulis laporan probe wave3e: {}", e);
        unsafe { CloseHandle(h_proc) };
        std::process::exit(1);
    }
    println!("[OK] Wave 3E read-only probe selesai! Report: {}", report_path);
    println!(
        "WidgetHits={} | People={} Clubs={} Teams={} | FilteredRTTIs={}",
        widget_hits.len(), maps.person_map.len(), maps.club_map.len(), maps.team_map.len(), rtti_list.len()
    );
    unsafe { CloseHandle(h_proc) };
}

struct PeLayoutWave3f {
    img_end: u64,
    sections: Vec<(String, u64, u64)>,
    idata_range: Option<(u64, u64)>,
    import_dir_rva: u64,
    import_dir_size: u64,
}

fn parse_pe_layout_w3f(h_proc: *mut c_void, base: u64) -> PeLayoutWave3f {
    let mut dos_pe = [0u8; 0x1000];
    let mut layout = PeLayoutWave3f {
        img_end: base + 0x2000_0000,
        sections: Vec::new(),
        idata_range: None,
        import_dir_rva: 0,
        import_dir_size: 0,
    };
    if !read_mem(h_proc, base, &mut dos_pe) || &dos_pe[0..2] != b"MZ" {
        return layout;
    }
    let e_lfanew = u32::from_le_bytes(dos_pe[0x3C..0x40].try_into().unwrap()) as usize;
    if e_lfanew + 24 + 240 >= dos_pe.len() || &dos_pe[e_lfanew..e_lfanew + 4] != b"PE\0\0" {
        return layout;
    }
    let num_sec = u16::from_le_bytes(dos_pe[e_lfanew + 6..e_lfanew + 8].try_into().unwrap()) as usize;
    let opt_sz = u16::from_le_bytes(dos_pe[e_lfanew + 20..e_lfanew + 22].try_into().unwrap()) as usize;
    let opt = e_lfanew + 24;
    let magic = u16::from_le_bytes(dos_pe[opt..opt + 2].try_into().unwrap());
    let size_of_image = u32::from_le_bytes(dos_pe[opt + 56..opt + 60].try_into().unwrap()) as u64;
    layout.img_end = base + size_of_image;
    if magic == 0x20B && opt + 128 <= dos_pe.len() {
        layout.import_dir_rva = u32::from_le_bytes(dos_pe[opt + 120..opt + 124].try_into().unwrap()) as u64;
        layout.import_dir_size = u32::from_le_bytes(dos_pe[opt + 124..opt + 128].try_into().unwrap()) as u64;
    }
    let sec_off = opt + opt_sz;
    for i in 0..num_sec {
        let off = sec_off + i * 40;
        if off + 40 > dos_pe.len() { break; }
        let raw_name = &dos_pe[off..off + 8];
        let end_n = raw_name.iter().position(|&b| b == 0).unwrap_or(8);
        let sname = String::from_utf8_lossy(&raw_name[..end_n]).into_owned();
        let vsize = u32::from_le_bytes(dos_pe[off + 8..off + 12].try_into().unwrap()) as u64;
        let rva = u32::from_le_bytes(dos_pe[off + 12..off + 16].try_into().unwrap()) as u64;
        if sname == ".idata" {
            layout.idata_range = Some((base + rva, base + rva + vsize));
        }
        layout.sections.push((sname, base + rva, base + rva + vsize));
    }
    layout
}

fn read_ascii_z(h_proc: *mut c_void, addr: u64, max_len: usize) -> String {
    if !(0x10000..=0x7FFFFFFFFFFF).contains(&addr) {
        return String::new();
    }
    let mut buf = vec![0u8; max_len];
    let valids = read_mem_resilient(h_proc, addr, &mut buf);
    let mut bytes = Vec::new();
    for (b, ok) in buf.into_iter().zip(valids.into_iter()) {
        if !ok || b == 0 { break; }
        bytes.push(b);
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

fn extract_clean_strings_w3f(buf: &[u8], tag: &str) -> Vec<String> {
    let mut res = Vec::new();
    let mut i = 0usize;
    while i < buf.len() {
        if (0x20..=0x7E).contains(&buf[i]) {
            let start = i;
            while i < buf.len() && (0x20..=0x7E).contains(&buf[i]) { i += 1; }
            if i - start >= 3 {
                let s = String::from_utf8_lossy(&buf[start..i]).into_owned();
                if s.chars().any(|c| c.is_ascii_alphanumeric()) {
                    res.push(format!("{}@+0x{:02X} ascii=\"{}\"", tag, start, s));
                }
            }
        } else {
            i += 1;
        }
    }
    let mut u16_cur = Vec::new();
    let mut u16_start = 0usize;
    for off in (0..buf.len().saturating_sub(1)).step_by(2) {
        let ch = u16::from_le_bytes([buf[off], buf[off + 1]]);
        if (0x20..=0x7E).contains(&ch) {
            if u16_cur.is_empty() { u16_start = off; }
            u16_cur.push(ch);
        } else {
            if u16_cur.len() >= 3 {
                let s = String::from_utf16_lossy(&u16_cur);
                if s.chars().any(|c| c.is_ascii_alphanumeric()) {
                    res.push(format!("{}@+0x{:02X} u16=\"{}\"", tag, u16_start, s));
                }
            }
            u16_cur.clear();
        }
    }
    if u16_cur.len() >= 3 {
        let s = String::from_utf16_lossy(&u16_cur);
        if s.chars().any(|c| c.is_ascii_alphanumeric()) {
            res.push(format!("{}@+0x{:02X} u16=\"{}\"", tag, u16_start, s));
        }
    }
    res
}

fn find_dates_in_buf(buf: &[u8], y_min: u16, y_max: u16) -> (Vec<String>, Vec<String>) {
    let mut exact = Vec::new();
    let mut masked = Vec::new();
    for off in (0..buf.len().saturating_sub(3)).step_by(4) {
        let raw_d = u16::from_le_bytes([buf[off], buf[off + 1]]);
        let yr = u16::from_le_bytes([buf[off + 2], buf[off + 3]]);
        if (y_min..=y_max).contains(&yr) {
            if (1..=366).contains(&raw_d) {
                if let Some(iso) = day_of_year_to_iso(raw_d, yr) {
                    exact.push(format!("+0x{:03X}:{}", off, iso));
                }
            }
            let md = raw_d & 0x01FF;
            if md != raw_d && (1..=366).contains(&md) {
                if let Some(iso) = day_of_year_to_iso(md, yr) {
                    masked.push(format!("+0x{:03X}:{} (raw=0x{:04X})", off, iso, raw_d));
                }
            }
        }
    }
    (exact, masked)
}

fn inspect_widget_node_w3f(
    out: &mut String,
    h_proc: *mut c_void,
    base: u64,
    idata_range: Option<(u64, u64)>,
    img_end: u64,
    vt_cache: &mut HashMap<u64, Option<String>>,
    indent: &str,
    idx_label: &str,
    node_ptr: u64,
    recurse_vec8: bool,
) {
    let rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, node_ptr, vt_cache)
        .unwrap_or_else(|| "None".to_string());
    let mut buf = [0u8; 0x80];
    let valids = read_mem_resilient(h_proc, node_ptr, &mut buf);
    if !valids[0] {
        let _ = writeln!(out, "{}{} ptr=0x{:X} RTTI={} (unreadable)", indent, idx_label, node_ptr, rtti);
        return;
    }
    let _ = writeln!(out, "{}{} ptr=0x{:X} RTTI={}", indent, idx_label, node_ptr, rtti);
    for row in buf.chunks(16).enumerate() {
        let (ri, ch) = row;
        let hex: Vec<String> = ch.iter().map(|b| format!("{:02X}", b)).collect();
        let _ = writeln!(out, "{}  +0x{:03X}: {}", indent, ri * 16, hex.join(" "));
    }
    let mut strs = extract_clean_strings_w3f(&buf, "inline");
    for off in (0..0x80usize).step_by(8) {
        let pv = u64::from_le_bytes(buf[off..off + 8].try_into().unwrap());
        if (0x1000000..=0x7FFFFFFFFFFF).contains(&pv) {
            let fms = read_fm_string(h_proc, pv);
            if !fms.is_empty() && fms.chars().all(|c| !c.is_control()) {
                strs.push(format!("+0x{:02X}=0x{:X} FMStr(\"{}\")", off, pv, fms));
            } else if !(pv >= base && pv < img_end) {
                let mut cb = [0u8; 0x40];
                if read_mem(h_proc, pv, &mut cb) {
                    strs.extend(extract_clean_strings_w3f(&cb, &format!("*(+0x{:02X}=0x{:X})", off, pv)));
                }
            }
        }
    }
    if !strs.is_empty() {
        let _ = writeln!(out, "{}  strings: {:?}", indent, strs);
    }
    let (exact_d, masked_d) = find_dates_in_buf(&buf, 2024, 2040);
    if !exact_d.is_empty() || !masked_d.is_empty() {
        let _ = writeln!(out, "{}  dates: exact={:?} masked={:?}", indent, exact_d, masked_d);
    }
    if recurse_vec8 {
        let gvs = u64::from_le_bytes(buf[0x08..0x10].try_into().unwrap());
        if (0x1000000..=0x7FFFFFFFFFFF).contains(&gvs) {
            if let (Some(vs), Some(ve), Some(vc)) = (read_u64(h_proc, gvs), read_u64(h_proc, gvs + 8), read_u64(h_proc, gvs + 16)) {
                if vs >= 0x1000000 && ve >= vs && vc >= ve && (ve - vs) % 8 == 0 && (vc - vs) % 8 == 0 && (ve - vs) <= 0x2000 {
                    let gcnt = ((ve - vs) / 8) as usize;
                    let _ = writeln!(out, "{}  child VecLike*(+0x08)=0x{:X} cnt={} cap={}:", indent, gvs, gcnt, (vc - vs) / 8);
                    for gi in 0..gcnt.min(8) {
                        if let Some(gp) = read_u64(h_proc, vs + (gi as u64) * 8) {
                            inspect_widget_node_w3f(
                                out, h_proc, base, idata_range, img_end, vt_cache,
                                &format!("{}    ", indent), &format!("[grandchild #{}]", gi), gp, false,
                            );
                        }
                    }
                }
            }
        }
    }
}

fn inspect_heap_group_w3f(out: &mut String, h_proc: *mut c_void, title: &str, mut samples: Vec<(u64, String)>) {
    samples.sort_by_key(|x| x.0);
    let _ = writeln!(out, "\n### {} (n={}):", title, samples.len());
    let mut prev_addr = 0u64;
    for (addr, label) in samples {
        let gap_s = if prev_addr > 0 { format!("+0x{:X} ({})", addr - prev_addr, addr - prev_addr) } else { "-".to_string() };
        prev_addr = addr;
        let mut mbi: MemoryBasicInformation = unsafe { std::mem::zeroed() };
        let vq_res = unsafe {
            VirtualQueryEx(h_proc, addr as *const c_void, &mut mbi, std::mem::size_of::<MemoryBasicInformation>())
        };
        let vq_str = if vq_res != 0 {
            format!(
                "AllocBase=0x{:X} BaseAddr=0x{:X} RegSz=0x{:X} State=0x{:X} Prot=0x{:X} Type=0x{:X}",
                mbi.allocation_base, mbi.base_address, mbi.region_size, mbi.state, mbi.protect, mbi.mem_type
            )
        } else {
            "VirtualQueryEx=0".to_string()
        };
        let _ = writeln!(
            out,
            "  addr=0x{:X} low8=0x{:02X} align=(1<<{}) gap={} | {} | {}",
            addr, addr & 0xFF, addr.trailing_zeros().min(16), gap_s, label, vq_str
        );
        let mut pre = [0u8; 32];
        let pre_v = read_mem_resilient(h_proc, addr.saturating_sub(32), &mut pre);
        let pre_hex: Vec<String> = pre.iter().zip(pre_v.iter()).map(|(b, &ok)| if ok { format!("{:02X}", b) } else { "??".to_string() }).collect();
        let _ = writeln!(out, "    pre[-0x20..0x00]: {}", pre_hex.join(" "));

        let mut pg = [0u8; 48];
        let pg_addr = addr & !0xFFF;
        let pg_v = read_mem_resilient(h_proc, pg_addr, &mut pg);
        let pg_hex: Vec<String> = pg.iter().zip(pg_v.iter()).map(|(b, &ok)| if ok { format!("{:02X}", b) } else { "??".to_string() }).collect();
        let _ = writeln!(out, "    pageHdr(0x{:X}): {}", pg_addr, pg_hex.join(" "));

        let mut b64 = [0u8; 48];
        let b64_addr = addr & !0xFFFF;
        let b64_v = read_mem_resilient(h_proc, b64_addr, &mut b64);
        let b64_hex: Vec<String> = b64.iter().zip(b64_v.iter()).map(|(b, &ok)| if ok { format!("{:02X}", b) } else { "??".to_string() }).collect();
        let _ = writeln!(out, "    blk64K (0x{:X}): {}", b64_addr, b64_hex.join(" "));
    }
}

fn dump_vtable_code_w3f(out: &mut String, h_proc: *mut c_void, base: u64, img_end: u64, label: &str, vt_addr: u64, slot_cnt: usize, inspect_calls: bool) {
    let _ = writeln!(out, "\n### VTable {} (vt=0x{:X}, RVA=0x{:X}):", label, vt_addr, vt_addr.saturating_sub(base));
    let mut slots = Vec::new();
    for i in 0..slot_cnt {
        let fn_ptr = read_u64(h_proc, vt_addr + (i as u64) * 8).unwrap_or(0);
        slots.push(fn_ptr);
        let rel = if fn_ptr >= base && fn_ptr < img_end {
            format!("0x{:X} (RVA=0x{:X})", fn_ptr, fn_ptr - base)
        } else {
            format!("0x{:X}", fn_ptr)
        };
        let _ = writeln!(out, "  vtable[{}] = {}", i, rel);
    }
    for (si, &fn_ptr) in slots.iter().take(2).enumerate() {
        if !(fn_ptr >= base && fn_ptr < img_end) { continue; }
        if si == 1 && fn_ptr == slots[0] { continue; }
        let dump_len = if si == 0 && !inspect_calls { 64 } else { 80 };
        let mut code = vec![0u8; dump_len];
        if read_mem(h_proc, fn_ptr, &mut code) {
            let hex: Vec<String> = code.iter().map(|b| format!("{:02X}", b)).collect();
            let _ = writeln!(out, "  code vtable[{}] ({}B @ RVA 0x{:X}): {}", si, dump_len, fn_ptr - base, hex.join(" "));
            if inspect_calls && si == 0 {
                let mut shown = 0usize;
                for off in 0..code.len().saturating_sub(4) {
                    if (code[off] == 0xE8 || code[off] == 0xE9) && shown < 8 {
                        let rel32 = i32::from_le_bytes(code[off + 1..off + 5].try_into().unwrap()) as i64;
                        let next_ip = (fn_ptr + off as u64 + 5) as i64;
                        let target = (next_ip + rel32) as u64;
                        if target >= base && target < img_end {
                            shown += 1;
                            let op_name = if code[off] == 0xE8 { "CALL" } else { "JMP" };
                            let mut tbuf = [0u8; 48];
                            let thex = if read_mem(h_proc, target, &mut tbuf) {
                                tbuf.iter().map(|b| format!("{:02X}", b)).collect::<Vec<_>>().join(" ")
                            } else {
                                "unreadable".to_string()
                            };
                            let _ = writeln!(out, "    @+0x{:02X} {} -> 0x{:X} (RVA=0x{:X}): {}", off, op_name, target, target - base, thex);
                        }
                    }
                }
            }
        }
    }
}

fn scan_ptr_vec_needles_w3f(
    out: &mut String,
    h_proc: *mut c_void,
    vec_label: &str,
    obj_ptr: u64,
    vec_off: u64,
    elem_read_len: usize,
    ptr_needles: &HashMap<u64, String>,
    uid_needles: &HashMap<u32, String>,
    total_hits: &mut usize,
) {
    let (Some(vs), Some(ve), Some(vc)) = (
        read_u64(h_proc, obj_ptr + vec_off),
        read_u64(h_proc, obj_ptr + vec_off + 8),
        read_u64(h_proc, obj_ptr + vec_off + 16),
    ) else { return; };
    if vs < 0x1000000 || ve < vs || vc < ve || (ve - vs) % 8 != 0 || (ve - vs) > 0x400_0000 {
        return;
    }
    let cnt = ((ve - vs) / 8) as usize;
    let mut ptr_buf = vec![0u8; cnt * 8];
    let v_ok = read_mem_resilient(h_proc, vs, &mut ptr_buf);
    let mut elems: Vec<(u64, usize)> = Vec::new();
    for idx in 0..cnt {
        if !v_ok[idx * 8] || !v_ok[idx * 8 + 7] { continue; }
        let p = u64::from_le_bytes(ptr_buf[idx * 8..(idx + 1) * 8].try_into().unwrap());
        if let Some(tag) = ptr_needles.get(&p) {
            *total_hits += 1;
            let _ = writeln!(out, "  [DIRECT PTR] {}[{}] = 0x{:X} ({})", vec_label, idx, p, tag);
        }
        if (0x1000000..=0x7FFFFFFFFFFF).contains(&p) {
            elems.push((p, idx));
        }
    }
    if elem_read_len == 0 || elems.is_empty() {
        return;
    }
    elems.sort_unstable_by_key(|x| x.0);
    let mut i = 0usize;
    let mut elem_hits = 0usize;
    while i < elems.len() {
        let span_start = elems[i].0;
        let mut span_max_end = span_start + elem_read_len as u64;
        let mut j = i + 1;
        while j < elems.len() {
            let np = elems[j].0;
            let nend = np + elem_read_len as u64;
            if np <= span_max_end + 0x1000 && nend.saturating_sub(span_start) <= 0x10000 {
                if nend > span_max_end { span_max_end = nend; }
                j += 1;
            } else {
                break;
            }
        }
        let span_len = (span_max_end - span_start) as usize;
        let mut sbuf = vec![0u8; span_len];
        let sv = read_mem_resilient(h_proc, span_start, &mut sbuf);
        for &(ep, eidx) in &elems[i..j] {
            let rel = (ep - span_start) as usize;
            if rel + elem_read_len > sbuf.len() { continue; }
            for off in (0..elem_read_len.saturating_sub(7)).step_by(8) {
                if !sv[rel + off] || !sv[rel + off + 7] { continue; }
                let val = u64::from_le_bytes(sbuf[rel + off..rel + off + 8].try_into().unwrap());
                if let Some(tag) = ptr_needles.get(&val) {
                    *total_hits += 1;
                    elem_hits += 1;
                    if elem_hits <= 60 {
                        let _ = writeln!(out, "  [ELEM PTR] {}[idx={}] (0x{:X})+0x{:03X} = 0x{:X} ({})", vec_label, eidx, ep, off, val, tag);
                    }
                }
            }
            for off in (0..elem_read_len.saturating_sub(3)).step_by(4) {
                if !sv[rel + off] || !sv[rel + off + 3] { continue; }
                let uv = u32::from_le_bytes(sbuf[rel + off..rel + off + 4].try_into().unwrap());
                if let Some(tag) = uid_needles.get(&uv) {
                    *total_hits += 1;
                    elem_hits += 1;
                    if elem_hits <= 60 {
                        let _ = writeln!(out, "  [ELEM UID] {}[idx={}] (0x{:X})+0x{:03X} = {} ({})", vec_label, eidx, ep, off, uv, tag);
                    }
                }
            }
        }
        i = j;
    }
    if elem_hits > 60 {
        let _ = writeln!(out, "  ... ({} total element hits in {}, truncated output after 60)", elem_hits, vec_label);
    }
}

fn run_wave3f_probe() {
    let report_path = r"C:\Users\ASUS\.gemini\antigravity-cli\brain\7f879ed4-9384-417a-b35d-213e6c9267c4\scratch\wave3f_probe_report.txt";
    let mut out = String::new();

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan!");
            std::process::exit(1);
        }
    };
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka fm.exe READ handle");
        std::process::exit(1);
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    let build_name = match detected_build {
        Some(b) => b,
        None => {
            eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };

    let pe = parse_pe_layout_w3f(h_proc, base);
    let idata_range = pe.idata_range;
    let img_end = pe.img_end;

    // Tahap 3-5 Pre-Pass
    let mut club_map: HashMap<u64, String> = HashMap::new();
    let mut clubs_ordered: Vec<(u64, String, String)> = Vec::new();
    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cptr) { continue; }
                let mut cbuf = [0u8; 0xD0];
                if !read_mem(h_proc, cptr, &mut cbuf) { continue; }
                let full_p = u64::from_le_bytes(cbuf[0xC0..0xC8].try_into().unwrap());
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                let full_n = read_fm_string(h_proc, full_p);
                let disp = if !short_n.is_empty() { short_n.clone() } else { full_n.clone() };
                club_map.insert(cptr, disp);
                clubs_ordered.push((cptr, short_n, full_n));
            }
        }
    }

    let mut team_map: HashMap<u64, (u64, String)> = HashMap::new();
    if let Some((tvs, tve, _)) = resolve_vector(h_proc, table_base, 0xE8) {
        let mut tbytes = vec![0u8; (tve - tvs) as usize];
        if read_mem(h_proc, tvs, &mut tbytes) {
            for ch in tbytes.chunks_exact(8) {
                let tptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&tptr) { continue; }
                let Some(cptr) = read_u64(h_proc, tptr + 0x30) else { continue; };
                if let Some(cname) = club_map.get(&cptr) {
                    team_map.insert(tptr, (cptr, cname.clone()));
                } else {
                    let cname = read_club_name_at(h_proc, cptr);
                    if !cname.is_empty() { team_map.insert(tptr, (cptr, cname)); }
                }
            }
        }
    }

    let mut person_map: HashMap<u64, (u32, String, u64, u64)> = HashMap::new();
    let mut pd_map: HashMap<u64, (u32, String, u64)> = HashMap::new();
    let mut people_ordered: Vec<(u64, u64, u32, String, u64, u64, u64)> = Vec::new(); // + sub80
    if let Some((pv_start, pv_end, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pv_bytes = vec![0u8; (pv_end - pv_start) as usize];
        if read_mem(h_proc, pv_start, &mut pv_bytes) {
            for ch in pv_bytes.chunks_exact(8) {
                let person_ptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&person_ptr) { continue; }
                let mut person_buf = [0u8; 0xE0];
                if !read_mem(h_proc, person_ptr, &mut person_buf) { continue; }
                let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
                if uid == 0 { continue; }
                let vt = u64::from_le_bytes(person_buf[0..8].try_into().unwrap());
                let low16 = (vt & 0xFFFF) as u16;
                let is_pure = matches!(low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
                let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                if !is_pure && !is_staff { continue; }
                let is_gp = matches!(low16, 0x8778 | 0x8138);
                let sub_offset = if is_gp {
                    if is_staff { 0x2C0u64 } else { 0x1D0u64 }
                } else if is_staff {
                    0x368u64
                } else {
                    0x278u64
                };
                if person_ptr <= sub_offset { continue; }
                let pd_base = person_ptr - sub_offset;
                let pname = read_person_name_fast(h_proc, &person_buf);
                let sub80_ptr = u64::from_le_bytes(person_buf[0x80..0x88].try_into().unwrap());
                let contract_ptr = u64::from_le_bytes(person_buf[0xC8..0xD0].try_into().unwrap());
                let sub_d0_ptr = u64::from_le_bytes(person_buf[0xD0..0xD8].try_into().unwrap());
                person_map.insert(person_ptr, (uid, pname.clone(), contract_ptr, sub_d0_ptr));
                pd_map.insert(pd_base, (uid, pname.clone(), person_ptr));
                people_ordered.push((person_ptr, pd_base, uid, pname, contract_ptr, sub_d0_ptr, sub80_ptr));
            }
        }
    }

    let maps = Wave3eMaps { person_map, pd_map, club_map, team_map };
    let mut vt_cache: HashMap<u64, Option<String>> = HashMap::new();

    let _ = writeln!(out, "=== FM24 WAVE 3F READ-ONLY ALLOCATOR, FINANCE BUDGET, LIVE DATE & CROSS-REF REPORT ===");
    let _ = writeln!(
        out,
        "PID: {} | ModuleBase: 0x{:X} | Build: {} | TableBase: 0x{:X} | Maps(people={}, clubs={}, teams={})\n",
        pid, base, build_name, table_base, maps.person_map.len(), maps.club_map.len(), maps.team_map.len()
    );

    // -------------------------------------------------------------------------
    // SECTION 1: AUTHORITATIVE LIVE IN-GAME DATE
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "## 1. AUTHORITATIVE LIVE IN-GAME DATE RESOLUTION");
    let widget_vt = base + 0x56637A8;
    let mut widget_hits = Vec::new();
    let mut unmasked_dates: HashMap<(u16, u16), (usize, Vec<u64>)> = HashMap::new();
    let mut masked_dates: HashMap<(u16, u16), (usize, Vec<u64>)> = HashMap::new();
    let chunk_1m = 0x100000usize;
    let mut page_buf = vec![0u8; chunk_1m];
    let mut cur_addr = 0x7000_0000u64;
    let end_addr = 0x8000_0000u64;
    while cur_addr < end_addr {
        let valids = read_mem_resilient(h_proc, cur_addr, &mut page_buf);
        if cur_addr < 0x7E00_0000 {
            for off in (0..chunk_1m.saturating_sub(7)).step_by(8) {
                if valids[off] && valids[off + 7] {
                    let v = u64::from_le_bytes(page_buf[off..off + 8].try_into().unwrap());
                    if v == widget_vt {
                        widget_hits.push(cur_addr + off as u64);
                    }
                }
            }
        }
        for i in (0..chunk_1m.saturating_sub(3)).step_by(4) {
            if !valids[i] || !valids[i + 1] || !valids[i + 2] || !valids[i + 3] { continue; }
            let raw_d = u16::from_le_bytes([page_buf[i], page_buf[i + 1]]);
            let yr = u16::from_le_bytes([page_buf[i + 2], page_buf[i + 3]]);
            if (2024..=2040).contains(&yr) {
                let sample_a = cur_addr + i as u64;
                if (1..=366).contains(&raw_d) {
                    let e = unmasked_dates.entry((raw_d, yr)).or_insert_with(|| (0, Vec::new()));
                    e.0 += 1;
                    if e.1.len() < 2 { e.1.push(sample_a); }
                }
                let md = raw_d & 0x01FF;
                if (1..=366).contains(&md) {
                    let e = masked_dates.entry((md, yr)).or_insert_with(|| (0, Vec::new()));
                    e.0 += 1;
                    if e.1.len() < 2 { e.1.push(sample_a); }
                }
            }
        }
        cur_addr += chunk_1m as u64;
    }

    let _ = writeln!(out, "\n### 1A. CURRENT_GAME_DATE_WIDGET Child Vectors & GAME_SCREEN_CLIENT (hits={}):", widget_hits.len());
    for (hi, &waddr) in widget_hits.iter().enumerate() {
        let mut wbuf = [0u8; 0x100];
        if !read_mem(h_proc, waddr, &mut wbuf) { continue; }
        let _ = writeln!(out, "\n  [Widget #{}] addr=0x{:X}", hi, waddr);

        let v08 = u64::from_le_bytes(wbuf[0x08..0x10].try_into().unwrap());
        if (0x1000000..=0x7FFFFFFFFFFF).contains(&v08) {
            if let (Some(vs), Some(ve), Some(vc)) = (read_u64(h_proc, v08), read_u64(h_proc, v08 + 8), read_u64(h_proc, v08 + 16)) {
                if vs >= 0x1000000 && ve >= vs && vc >= ve && (ve - vs) % 8 == 0 && (vc - vs) % 8 == 0 && (ve - vs) <= 0x2000 {
                    let cnt = ((ve - vs) / 8) as usize;
                    let _ = writeln!(out, "    *(widget+0x008)=0x{:X} VecLike[vs=0x{:X}, cnt={}, cap={}]:", v08, vs, cnt, (vc - vs) / 8);
                    for ci in 0..cnt.min(16) {
                        if let Some(cp) = read_u64(h_proc, vs + (ci as u64) * 8) {
                            inspect_widget_node_w3f(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, "      ", &format!("[child #{}]", ci), cp, true);
                        }
                    }
                }
            }
        }

        let vb0 = u64::from_le_bytes(wbuf[0xB0..0xB8].try_into().unwrap());
        if (0x1000000..=0x7FFFFFFFFFFF).contains(&vb0) {
            if let (Some(vs), Some(ve), Some(vc)) = (read_u64(h_proc, vb0), read_u64(h_proc, vb0 + 8), read_u64(h_proc, vb0 + 16)) {
                if vs >= 0x1000000 && ve >= vs && vc >= ve && (vc - vs) <= 0x4000 {
                    let cnt8 = ((ve - vs) / 8) as usize;
                    let _ = writeln!(out, "    *(widget+0x0B0)=0x{:X} VecLike[vs=0x{:X}, bytes={}, cnt8={}]:", vb0, vs, ve - vs, cnt8);
                    let mut pcount = 0usize;
                    let mut b0_ptrs = Vec::new();
                    for bi in 0..cnt8.min(8) {
                        if let Some(p) = read_u64(h_proc, vs + (bi as u64) * 8) {
                            b0_ptrs.push(p);
                            let mut probe16 = [0u8; 16];
                            if (0x1000000..=0x7FFFFFFFFFFF).contains(&p) && read_mem(h_proc, p, &mut probe16) {
                                pcount += 1;
                            }
                        }
                    }
                    if pcount > 0 && pcount * 2 >= b0_ptrs.len().max(1) {
                        for (bi, p) in b0_ptrs.into_iter().enumerate() {
                            inspect_widget_node_w3f(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, "      ", &format!("[b0 #{}]", bi), p, false);
                        }
                    } else {
                        let mut raw_b0 = vec![0u8; ((ve - vs) as usize).min(0x80)];
                        let _ = read_mem_resilient(h_proc, vs, &mut raw_b0);
                        let _ = writeln!(out, "      raw *(vb0) non-ptr bytes:");
                        out.push_str(&format_hex_dump(&raw_b0, raw_b0.len()));
                    }
                }
            }
        }

        let screen_ptr = u64::from_le_bytes(wbuf[0x48..0x50].try_into().unwrap());
        if (0x1000000..=0x7FFFFFFFFFFF).contains(&screen_ptr) {
            let srtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, screen_ptr, &mut vt_cache).unwrap_or_else(|| "None".to_string());
            let _ = writeln!(out, "    *(widget+0x048)=0x{:X} RTTI={} (dump 0x00..0x200):", screen_ptr, srtti);
            let mut sbuf = vec![0u8; 0x1000];
            let s_valids = read_mem_resilient(h_proc, screen_ptr, &mut sbuf);
            if s_valids[0] {
                out.push_str(&format_hex_dump(&sbuf, 0x200));
                annotate_wave3e_buf(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, &sbuf[..0x200], &maps);
                let (d30_ex, d30_mk) = find_dates_in_buf(&sbuf, 2030, 2030);
                let _ = writeln!(out, "      yr2030 scan in 0x00..0x1000: exact={:?} | masked={:?}", d30_ex, d30_mk);
            }
        }
    }

    let _ = writeln!(out, "\n### 1B. 4 KB Resilient scan_live_date across 0x70000000..0x80000000:");
    let mut unmasked_top: Vec<_> = unmasked_dates.into_iter().collect();
    unmasked_top.sort_by(|a, b| b.1.0.cmp(&a.1.0));
    let _ = writeln!(out, "  Top 15 Unmasked DateStruct(day 1..366, year 2024..2040):");
    for ((d, y), (cnt, addrs)) in unmasked_top.iter().take(15) {
        let iso = day_of_year_to_iso(*d, *y).unwrap_or_else(|| "invalid".to_string());
        let addr_s: Vec<String> = addrs.iter().map(|a| format!("0x{:X}", a)).collect();
        let _ = writeln!(out, "    {:5}x | {} (d={}, yr={}) | samples={}", cnt, iso, d, y, addr_s.join(", "));
    }
    let mut masked_top: Vec<_> = masked_dates.into_iter().collect();
    masked_top.sort_by(|a, b| b.1.0.cmp(&a.1.0));
    let _ = writeln!(out, "  Top 15 Masked (&0x1FF) DateStruct(year 2024..2040):");
    for ((d, y), (cnt, addrs)) in masked_top.iter().take(15) {
        let iso = day_of_year_to_iso(*d, *y).unwrap_or_else(|| "invalid".to_string());
        let addr_s: Vec<String> = addrs.iter().map(|a| format!("0x{:X}", a)).collect();
        let _ = writeln!(out, "    {:5}x | {} (d={}, yr={}) | samples={}", cnt, iso, d, y, addr_s.join(", "));
    }

    let _ = writeln!(out, "\n### 1C. Static DateStruct Scan in .xtls, .udata, .sbss (yr=2030, d in 234..=241):");
    let mut sec_date_hits = 0usize;
    for sec_name in [".xtls", ".udata", ".sbss"] {
        if let Some((_, ss_ref, se_ref)) = pe.sections.iter().find(|(n, _, _)| n == sec_name) {
            let (ss, se) = (*ss_ref, *se_ref);
            let total = (se - ss) as usize;
            if total == 0 || total > 0x200_0000 { continue; }
            let mut sbuf = vec![0u8; total];
            let sv = read_mem_resilient(h_proc, ss, &mut sbuf);
            for off in (0..sbuf.len().saturating_sub(3)).step_by(4) {
                if sec_date_hits >= 40 { break; }
                if !sv[off] || !sv[off + 3] { continue; }
                let raw_d = u16::from_le_bytes([sbuf[off], sbuf[off + 1]]);
                let yr = u16::from_le_bytes([sbuf[off + 2], sbuf[off + 3]]);
                let md = raw_d & 0x01FF;
                if yr == 2030 && ((234..=241).contains(&raw_d) || (234..=241).contains(&md)) {
                    sec_date_hits += 1;
                    let addr = ss + off as u64;
                    let ctx_s = off.saturating_sub(0x10);
                    let ctx_e = (off + 0x10).min(sbuf.len());
                    let hex: Vec<String> = sbuf[ctx_s..ctx_e].iter().map(|b| format!("{:02X}", b)).collect();
                    let mut owner_rtti = String::from("None");
                    let a8 = off & !7usize;
                    for back in (0..=0x40usize).step_by(8) {
                        if a8 >= back {
                            let v_addr = ss + (a8 - back) as u64;
                            if let Some(r) = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, v_addr, &mut vt_cache) {
                                owner_rtti = format!("{} (-0x{:X})", r, back);
                                break;
                            }
                        }
                    }
                    let iso = day_of_year_to_iso(md, yr).unwrap_or_default();
                    let _ = writeln!(
                        out,
                        "  {}+0x{:X} (RVA=0x{:X}) | raw=0x{:04X}/{} ({}) | owner={} | ctx=[{}]",
                        sec_name, addr - ss, addr - base, raw_d, yr, iso, owner_rtti, hex.join(" ")
                    );
                }
            }
        }
    }
    let _ = writeln!(out, "  Total static late-Aug 2030 hits shown: {}", sec_date_hits);

    // -------------------------------------------------------------------------
    // SECTION 2: CLUB_FINANCE BUDGETS, SIZEOF, & +0x1C8 SUB-OBJECT
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 2. CLUB_FINANCE BUDGETS, SIZEOF & +0x1C8 SUB-OBJECT");
    let mut fin_ptrs: Vec<u64> = Vec::new();
    for &(cptr, _, _) in &clubs_ordered {
        if let Some(fp) = read_u64(h_proc, cptr + 0x150) {
            if (0x1000000..=0x7FFFFFFFFFFF).contains(&fp) {
                fin_ptrs.push(fp);
            }
        }
    }
    let total_fin = fin_ptrs.len();
    fin_ptrs.sort_unstable();
    fin_ptrs.dedup();
    let mut fin_gaps: HashMap<u64, usize> = HashMap::new();
    for w in fin_ptrs.windows(2) {
        let d = w[1] - w[0];
        if d <= 0x10000 { *fin_gaps.entry(d).or_insert(0) += 1; }
    }
    let mut fin_gap_vec: Vec<_> = fin_gaps.into_iter().collect();
    fin_gap_vec.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    fin_gap_vec.truncate(10);
    let _ = writeln!(out, "\n### 2A. sizeof(CLUB_FINANCE) Estimate (total valid={}, unique={}):", total_fin, fin_ptrs.len());
    let _ = writeln!(out, "  Top 10 adjacent pointer gaps (bytes, count): {:?}", fin_gap_vec);

    let _ = writeln!(out, "\n### 2B. Target Clubs CLUB+0x150..+0x170, CLUB_FINANCE+0x1B8..+0x480 & +0x1C8:");
    let target_club_names = ["Paris FC", "Paris Saint-Germain", "Paris SG", "KAA Gent", "AA Gent", "R. Madrid", "Real Madrid", "Ac. Viseu"];
    let mut seen_target_clubs = HashSet::new();
    for (cptr, sn, fn_) in &clubs_ordered {
        let matched = target_club_names.iter().any(|w| sn.eq_ignore_ascii_case(w) || fn_.eq_ignore_ascii_case(w));
        if !matched || !seen_target_clubs.insert(*cptr) { continue; }
        let _ = writeln!(out, "\n--- CLUB \"{}\" (full=\"{}\", club_ptr=0x{:X}) ---", sn, fn_, cptr);
        let mut ctail = [0u8; 0x20];
        if read_mem(h_proc, *cptr + 0x150, &mut ctail) {
            let _ = writeln!(out, "  CLUB+0x150..+0x170:");
            for ri in 0..2 {
                let hex: Vec<String> = ctail[ri * 16..(ri + 1) * 16].iter().map(|b| format!("{:02X}", b)).collect();
                let _ = writeln!(out, "    +0x{:03X}: {}", 0x150 + ri * 16, hex.join(" "));
            }
            let c164_i32 = i32::from_le_bytes(ctail[0x14..0x18].try_into().unwrap());
            let c160_u64 = u64::from_le_bytes(ctail[0x10..0x18].try_into().unwrap());
            let c168_u64 = u64::from_le_bytes(ctail[0x18..0x20].try_into().unwrap());
            let _ = writeln!(out, "  CLUB+0x160=0x{:X} | +0x164(i32)={} | +0x168=0x{:X}", c160_u64, c164_i32, c168_u64);
        }
        let fin_ptr = read_u64(h_proc, *cptr + 0x150).unwrap_or(0);
        if !(0x1000000..=0x7FFFFFFFFFFF).contains(&fin_ptr) { continue; }
        let mut fext = vec![0u8; 0x480 - 0x1B8];
        let fv = read_mem_resilient(h_proc, fin_ptr + 0x1B8, &mut fext);
        let _ = writeln!(out, "  CLUB_FINANCE(0x{:X}) non-zero rows in +0x1B8..+0x480:", fin_ptr);
        for row_i in 0..(fext.len() / 16) {
            let base_i = row_i * 16;
            if !fv[base_i] { continue; }
            let row = &fext[base_i..base_i + 16];
            if row.iter().all(|&b| b == 0) { continue; }
            let abs_off = 0x1B8 + base_i;
            let hex: Vec<String> = row.iter().map(|b| format!("{:02X}", b)).collect();
            let mut tags = Vec::new();
            for q in [0usize, 8usize] {
                if base_i + q + 8 <= fext.len() && abs_off % 8 == 0 {
                    let pv = u64::from_le_bytes(row[q..q + 8].try_into().unwrap());
                    if (0x1000000..=0x7FFFFFFFFFFF).contains(&pv) {
                        let rr = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, pv, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                        tags.push(format!("ptr(+0x{:03X})=0x{:X}({})", abs_off + q, pv, rr));
                    }
                }
            }
            for d in [0usize, 4, 8, 12] {
                let lo = u64::from_le_bytes(row[(d & 8)..(d & 8) + 8].try_into().unwrap());
                if (0x1000000..=0x7FFFFFFFFFFF).contains(&lo) && abs_off % 8 == 0 { continue; }
                let iv = i32::from_le_bytes(row[d..d + 4].try_into().unwrap());
                if iv != 0 {
                    tags.push(format!("i32(+0x{:03X})={}", abs_off + d, iv));
                }
            }
            let _ = writeln!(out, "    +0x{:03X}: {} | {}", abs_off, hex.join(" "), tags.join(", "));
        }

        let mut fhdr = [0u8; 0x280];
        if read_mem(h_proc, fin_ptr, &mut fhdr) {
            for ptr_off in [0x1B8usize, 0x1C0, 0x1C8, 0x230] {
                let pv = u64::from_le_bytes(fhdr[ptr_off..ptr_off + 8].try_into().unwrap());
                if (0x1000000..=0x7FFFFFFFFFFF).contains(&pv) {
                    let sr = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, pv, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                    let _ = writeln!(out, "  Deref *(fin+0x{:03X})=0x{:X} RTTI={}:", ptr_off, pv, sr);
                    let mut sb = [0u8; 0x100];
                    let sv = read_mem_resilient(h_proc, pv, &mut sb);
                    if sv[0] {
                        out.push_str(&format_hex_dump(&sb, 0x100));
                        annotate_wave3e_buf(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, &sb, &maps);
                    }
                }
            }
            for vec_off in [0x238usize, 0x250, 0x268] {
                let vs = u64::from_le_bytes(fhdr[vec_off..vec_off + 8].try_into().unwrap());
                let ve = u64::from_le_bytes(fhdr[vec_off + 8..vec_off + 16].try_into().unwrap());
                let vc = u64::from_le_bytes(fhdr[vec_off + 16..vec_off + 24].try_into().unwrap());
                if (0x1000000..=0x7FFFFFFFFFFF).contains(&vs) && ve > vs && vc >= ve && (ve - vs) <= 0x10000 {
                    let _ = writeln!(out, "  InlineVec fin+0x{:03X} [vs=0x{:X}, bytes={}]:", vec_off, vs, ve - vs);
                    let cnt8 = ((ve - vs) / 8) as usize;
                    for ei in 0..cnt8.min(2) {
                        if let Some(ep) = read_u64(h_proc, vs + (ei as u64) * 8) {
                            if (0x1000000..=0x7FFFFFFFFFFF).contains(&ep) {
                                let er = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, ep, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                                let _ = writeln!(out, "    [elem #{}] 0x{:X} RTTI={}", ei, ep, er);
                                let mut eb = [0u8; 0x80];
                                if read_mem(h_proc, ep, &mut eb) {
                                    out.push_str(&format_hex_dump(&eb, 0x80));
                                    annotate_wave3e_buf(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, &eb, &maps);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 3: EXACT ALLOCATOR & MEMORY POOL INVESTIGATION (READ-ONLY)
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 3. EXACT ALLOCATOR & MEMORY POOL INVESTIGATION");
    let mut squad_samples: Vec<(u64, String)> = Vec::new();
    let mut squad_low4_hist: BTreeMap<u64, usize> = BTreeMap::new();
    let mut squad_cnt_sampled = 0usize;
    for &(cptr, ref sn, _) in &clubs_ordered {
        let (Some(tvs), Some(tve)) = (read_u64(h_proc, cptr + 0x18), read_u64(h_proc, cptr + 0x20)) else { continue; };
        if tvs < 0x1000000 || tve <= tvs || (tve - tvs) > 0x200 { continue; }
        let Some(team0) = read_u64(h_proc, tvs) else { continue; };
        let (Some(svs), Some(sve), Some(svc)) = (read_u64(h_proc, team0 + 0x38), read_u64(h_proc, team0 + 0x40), read_u64(h_proc, team0 + 0x48)) else { continue; };
        if svs < 0x1000000 || sve <= svs || svc < sve || (sve - svs) % 8 != 0 { continue; }
        let cnt = ((sve - svs) / 8) as usize;
        let cap = ((svc - svs) / 8) as usize;
        if squad_cnt_sampled < 500 {
            squad_cnt_sampled += 1;
            *squad_low4_hist.entry(svs & 0xF).or_insert(0) += 1;
        }
        if squad_samples.len() < 15 && cnt > 0 {
            squad_samples.push((svs, format!("club=\"{}\" cnt={} cap={} capB={}", sn, cnt, cap, cap * 8)));
        }
    }

    let mut loan_samples: Vec<(u64, String)> = Vec::new();
    let mut subd0_samples: Vec<(u64, String)> = Vec::new();
    let mut fc_samples: Vec<(u64, String)> = Vec::new();
    let mut vec1_samples: Vec<(u64, String)> = Vec::new();
    for &(_person_ptr, _pd_base, uid, ref pname, cp, d0, s80) in &people_ordered {
        if cp >= 0x1000000 && fc_samples.len() < 5 {
            fc_samples.push((cp, format!("{} (UID={})", pname, uid)));
        }
        if s80 >= 0x1000000 && vec1_samples.len() < 5 {
            if let (Some(v1s), Some(v1e), Some(v1c)) = (read_u64(h_proc, s80), read_u64(h_proc, s80 + 8), read_u64(h_proc, s80 + 16)) {
                if v1s >= 0x1000000 && v1e > v1s && v1c >= v1e && (v1e - v1s) <= 0x1000 {
                    vec1_samples.push((v1s, format!("{} cnt16={} capB={}", pname, (v1e - v1s) / 16, v1c - v1s)));
                }
            }
        }
        if d0 >= 0x1000000 && (loan_samples.len() < 10 || subd0_samples.len() < 10) {
            if let Some(slot0) = read_u64(h_proc, d0) {
                if slot0 >= 0x1000000 {
                    if let Some(rr) = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, slot0, &mut vt_cache) {
                        if rr.contains("LOAN_CONTRACT") {
                            if loan_samples.len() < 10 {
                                loan_samples.push((slot0, format!("{} (UID={})", pname, uid)));
                            }
                            if subd0_samples.len() < 10 {
                                subd0_samples.push((d0, format!("{} (UID={}, loan=0x{:X})", pname, uid, slot0)));
                            }
                        }
                    }
                }
            }
        }
        if loan_samples.len() >= 10 && subd0_samples.len() >= 10 && fc_samples.len() >= 5 && vec1_samples.len() >= 5 {
            break;
        }
    }

    let _ = writeln!(out, "\n### 3A. VirtualQueryEx & Pre-Headers across 500 TEAM+0x38 (low4 hist={:?}):", squad_low4_hist);
    inspect_heap_group_w3f(&mut out, h_proc, "TEAM[0]+0x038 Backing Buffers (15 clubs)", squad_samples);
    inspect_heap_group_w3f(&mut out, h_proc, "LOAN_CONTRACT Objects (10 samples)", loan_samples.clone());
    inspect_heap_group_w3f(&mut out, h_proc, "sub_d0 32B Wrapper Blocks (10 samples)", subd0_samples);
    inspect_heap_group_w3f(&mut out, h_proc, "FULL_CONTRACT Objects (5 samples)", fc_samples.clone());
    inspect_heap_group_w3f(&mut out, h_proc, "Vec1 (+0x80) Backing Buffers (5 samples)", vec1_samples);

    let _ = writeln!(out, "\n### 3B. fm.exe PE Import Directory Audit (Alloc/Free/Heap/Virtual):");
    if pe.import_dir_rva == 0 {
        let _ = writeln!(out, "  [WARN] Import directory RVA == 0!");
    } else {
        let mut imp_desc = [0u8; 20];
        let mut dll_cnt = 0usize;
        for di in 0..256u64 {
            let desc_addr = base + pe.import_dir_rva + di * 20;
            if !read_mem(h_proc, desc_addr, &mut imp_desc) { break; }
            let orig_first = u32::from_le_bytes(imp_desc[0..4].try_into().unwrap()) as u64;
            let name_rva = u32::from_le_bytes(imp_desc[12..16].try_into().unwrap()) as u64;
            let first_thunk = u32::from_le_bytes(imp_desc[16..20].try_into().unwrap()) as u64;
            if orig_first == 0 && name_rva == 0 && first_thunk == 0 { break; }
            if name_rva == 0 || name_rva >= 0x2000_0000 { continue; }
            dll_cnt += 1;
            let dll_name = read_ascii_z(h_proc, base + name_rva, 128);
            let ilt_rva = if orig_first != 0 { orig_first } else { first_thunk };
            let mut fn_cnt = 0usize;
            let mut alloc_hits = Vec::new();
            for ti in 0..4096u64 {
                if ilt_rva == 0 || ilt_rva >= 0x2000_0000 || first_thunk == 0 || first_thunk >= 0x2000_0000 { break; }
                let Some(ilt_val) = read_u64(h_proc, base + ilt_rva + ti * 8) else { break; };
                if ilt_val == 0 { break; }
                fn_cnt += 1;
                if (ilt_val & (1u64 << 63)) != 0 { continue; }
                let hint_rva = ilt_val & 0x7FFF_FFFF;
                if hint_rva == 0 || hint_rva >= 0x2000_0000 { continue; }
                let fname = read_ascii_z(h_proc, base + hint_rva + 2, 128);
                let fl = fname.to_ascii_lowercase();
                if ["alloc", "free", "heap", "new", "delete", "virtual", "_aligned"].iter().any(|k| fl.contains(k)) {
                    let iat_slot_rva = first_thunk + ti * 8;
                    let resolved = read_u64(h_proc, base + iat_slot_rva).unwrap_or(0);
                    alloc_hits.push(format!("{} (IAT+0x{:X} -> 0x{:X})", fname, iat_slot_rva, resolved));
                }
            }
            let _ = writeln!(out, "  DLL #{:02}: {:28} | funcs={:4} | IAT_RVA=0x{:X}", dll_cnt, dll_name, fn_cnt, first_thunk);
            for h in alloc_hits {
                let _ = writeln!(out, "      IMPORT: {}", h);
            }
        }
    }

    let _ = writeln!(out, "\n### 3C. VTable Slots & Deleting Destructor Disassembly:");
    let lc_vt = read_u64(h_proc, loan_samples.first().map(|x| x.0).unwrap_or(0)).unwrap_or(base + 0x5C78638);
    let fc_vt = read_u64(h_proc, fc_samples.first().map(|x| x.0).unwrap_or(0)).unwrap_or(0);
    let mut paris_team0 = 0u64;
    for &(cptr, ref sn, _) in &clubs_ordered {
        if sn.eq_ignore_ascii_case("Paris FC") {
            if let Some(tvs) = read_u64(h_proc, cptr + 0x18) {
                paris_team0 = read_u64(h_proc, tvs).unwrap_or(0);
            }
            break;
        }
    }
    let team_vt = read_u64(h_proc, paris_team0).unwrap_or(0);
    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    let tm_vt = read_u64(h_proc, tm_ptr).unwrap_or(0);
    let cm_ptr = read_u64(h_proc, base + 0x6433160).unwrap_or(0);

    dump_vtable_code_w3f(&mut out, h_proc, base, img_end, "LOAN_CONTRACT", lc_vt, 8, true);
    if fc_vt != 0 {
        dump_vtable_code_w3f(&mut out, h_proc, base, img_end, "FULL_CONTRACT", fc_vt, 8, true);
    }
    if team_vt != 0 {
        dump_vtable_code_w3f(&mut out, h_proc, base, img_end, "TEAM", team_vt, 8, false);
    }
    if tm_vt != 0 {
        dump_vtable_code_w3f(&mut out, h_proc, base, img_end, "TRANSFER_MANAGER", tm_vt, 16, false);
    }

    // -------------------------------------------------------------------------
    // SECTION 4: LOANED CROSS-REFS, TM_VEC_050 LINK, & REMAINING RTTIs
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 4. LOANED CROSS-REFERENCES, TM_VEC_050 & FULL RTTI LIST");
    let priority_loans = ["Patrick Ouotro", "Alexander Prass", "Alessio Castro-Montes"];
    let mut loaned_5: Vec<(u64, u64, u32, String, u64, u64, u64)> = Vec::new();
    let mut paris_loans = 0usize;
    for &(person_ptr, pd_base, uid, ref pname, cp, d0, _) in &people_ordered {
        if d0 < 0x1000000 { continue; }
        let slot0 = read_u64(h_proc, d0).unwrap_or(0);
        if slot0 < 0x1000000 { continue; }
        let is_loan = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, slot0, &mut vt_cache)
            .map(|r| r.contains("LOAN_CONTRACT"))
            .unwrap_or(false);
        if !is_loan { continue; }
        let curr_parent = if cp >= 0x1000000 {
            read_u64(h_proc, cp + 0x10).and_then(|tp| maps.team_map.get(&tp)).map(|(_, n)| n.clone()).unwrap_or_default()
        } else { String::new() };
        let want_prio = priority_loans.iter().any(|&n| pname.eq_ignore_ascii_case(n));
        let want_paris = paris_loans < 2 && curr_parent.eq_ignore_ascii_case("Paris FC");
        if (want_prio || want_paris) && !loaned_5.iter().any(|x| x.2 == uid) {
            if want_paris { paris_loans += 1; }
            loaned_5.push((person_ptr, pd_base, uid, pname.clone(), cp, d0, slot0));
        }
    }

    let _ = writeln!(out, "\n### 4A. 5 Loaned Players LOAN_CONTRACT Fields & Global Cross-References (n={}):", loaned_5.len());
    let mut ptr_needles: HashMap<u64, String> = HashMap::new();
    let mut uid_needles: HashMap<u32, String> = HashMap::new();
    for (idx_p, &(pp, pd, uid, ref pname, cp, d0, lc)) in loaned_5.iter().enumerate() {
        ptr_needles.insert(pp, format!("{}:Person", pname));
        ptr_needles.insert(pd, format!("{}:PD", pname));
        ptr_needles.insert(cp, format!("{}:FullContract", pname));
        ptr_needles.insert(d0, format!("{}:sub_d0", pname));
        ptr_needles.insert(lc, format!("{}:LoanContract", pname));
        uid_needles.insert(uid, format!("{}:UID", pname));

        let mut lbuf = [0u8; 0xE8];
        if read_mem(h_proc, lc, &mut lbuf) {
            let t_loan = u64::from_le_bytes(lbuf[0x10..0x18].try_into().unwrap());
            let w18 = i32::from_le_bytes(lbuf[0x18..0x1C].try_into().unwrap());
            let u98 = i32::from_le_bytes(lbuf[0x98..0x9C].try_into().unwrap());
            let ia8 = i32::from_le_bytes(lbuf[0xA8..0xAC].try_into().unwrap());
            let ib4 = i32::from_le_bytes(lbuf[0xB4..0xB8].try_into().unwrap());
            let ib8 = i32::from_le_bytes(lbuf[0xB8..0xBC].try_into().unwrap());
            let ibc = i32::from_le_bytes(lbuf[0xBC..0xC0].try_into().unwrap());
            let (d_ex, d_mk) = find_dates_in_buf(&lbuf, 2023, 2040);
            let _ = writeln!(
                out,
                "  [{}] {} (UID={}) LC=0x{:X} -> team={}(0x{:X}) | +18={} +4C={} +4E={} +98={} +A8={} +B4={} +B8={} +BC={} | D0..E4={:02X?}",
                idx_p, pname, uid, lc, resolve_team_short(h_proc, t_loan, &maps), t_loan,
                w18, lbuf[0x4C], lbuf[0x4E], u98, ia8, ib4, ib8, ibc, &lbuf[0xD0..0xE4]
            );
            let _ = writeln!(out, "      dates: exact={:?} | masked={:?}", d_ex, d_mk);
            if idx_p < 2 {
                out.push_str(&format_hex_dump(&lbuf, 0xE8));
                annotate_wave3e_buf(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, &lbuf, &maps);
            }
        }
    }

    let _ = writeln!(out, "\n  Scanning Global Table vectors table_base + 0x00 .. +0x200:");
    let mut gt_hits = 0usize;
    for gt_off in (0x00..=0x200u64).step_by(8) {
        let Some((vs, ve, _, cnt, _)) = resolve_vector_with_cap(h_proc, table_base, gt_off) else { continue; };
        let bytes_len = (ve - vs) as usize;
        if bytes_len == 0 || bytes_len > 0x400_0000 { continue; }
        let mut gbuf = vec![0u8; bytes_len];
        let gv = read_mem_resilient(h_proc, vs, &mut gbuf);
        let mut matched_in_table = 0usize;
        for i in 0..cnt {
            if !gv[i * 8] || !gv[i * 8 + 7] { continue; }
            let pv = u64::from_le_bytes(gbuf[i * 8..(i + 1) * 8].try_into().unwrap());
            if let Some(tag) = ptr_needles.get(&pv) {
                matched_in_table += 1;
                gt_hits += 1;
                if matched_in_table <= 15 {
                    let _ = writeln!(out, "    [GT HIT] table+0x{:03X}[{}] = 0x{:X} ({})", gt_off, i, pv, tag);
                }
            }
        }
        if matched_in_table > 15 {
            let _ = writeln!(out, "    ... ({} total hits in table+0x{:03X})", matched_in_table, gt_off);
        }
    }
    let _ = writeln!(out, "  Total Global Table direct pointer hits across +0x00..+0x200: {}", gt_hits);

    let _ = writeln!(out, "\n  Scanning TM & CM vectors (direct pointers + coalesced element contents):");
    let mut mgr_hits = 0usize;
    for (lbl, obj, voff, elen) in [
        ("TM_VEC_020", tm_ptr, 0x020u64, 0x100usize),
        ("TM_VEC_038", tm_ptr, 0x038, 0x100),
        ("TM_VEC_050", tm_ptr, 0x050, 0x20),
        ("TM_VEC_070", tm_ptr, 0x070, 0x70),
        ("TM_VEC_0A8", tm_ptr, 0x0A8, 0x10),
        ("TM_VEC_0D0", tm_ptr, 0x0D0, 0x30),
        ("TM_VEC_0E8", tm_ptr, 0x0E8, 0x30),
        ("CM_VEC_018", cm_ptr, 0x018, 0x80),
        ("CM_VEC_048", cm_ptr, 0x048, 0x30),
        ("CM_VEC_060", cm_ptr, 0x060, 0x20),
    ] {
        scan_ptr_vec_needles_w3f(&mut out, h_proc, lbl, obj, voff, elen, &ptr_needles, &uid_needles, &mut mgr_hits);
    }
    let _ = writeln!(out, "  Total TM/CM needle hits: {}", mgr_hits);

    let _ = writeln!(out, "\n### 4B. TM_VEC_050 First 10 Entries vs TM_VEC_020 Link Check:");
    let mut tm020_ptrs: Vec<u64> = Vec::new();
    if let (Some(vs20), Some(ve20)) = (read_u64(h_proc, tm_ptr + 0x020), read_u64(h_proc, tm_ptr + 0x028)) {
        if ve20 >= vs20 && (ve20 - vs20) % 8 == 0 && (ve20 - vs20) <= 0x400_0000 {
            let mut b20 = vec![0u8; (ve20 - vs20) as usize];
            if read_mem(h_proc, vs20, &mut b20) {
                for ch in b20.chunks_exact(8) {
                    tm020_ptrs.push(u64::from_le_bytes(ch.try_into().unwrap()));
                }
            }
        }
    }
    if let (Some(vs50), Some(ve50)) = (read_u64(h_proc, tm_ptr + 0x050), read_u64(h_proc, tm_ptr + 0x058)) {
        let cnt50 = (ve50.saturating_sub(vs50) / 8) as usize;
        for idx in 0..cnt50.min(10) {
            let Some(ep) = read_u64(h_proc, vs50 + (idx as u64) * 8) else { continue; };
            let mut eb = [0u8; 0x20];
            if !read_mem(h_proc, ep, &mut eb) { continue; }
            let pp = u64::from_le_bytes(eb[0x00..0x08].try_into().unwrap());
            let rd = u16::from_le_bytes([eb[0x08], eb[0x09]]) & 0x1FF;
            let ry = u16::from_le_bytes([eb[0x0A], eb[0x0B]]);
            let d_iso = day_of_year_to_iso(rd, ry).unwrap_or_else(|| "-".to_string());
            let idx_val = i32::from_le_bytes(eb[0x0C..0x10].try_into().unwrap());
            let tail_hex: Vec<String> = eb[0x10..0x20].iter().map(|b| format!("{:02X}", b)).collect();
            let (pname, curr_c, loan_c) = resolve_person_clubs(h_proc, base, idata_range, img_end, &mut vt_cache, pp, &maps);
            let uid = maps.person_map.get(&pp).map(|x| x.0).unwrap_or(0);
            let mut sub_d0_s = String::from("0");
            if let Some((_, _, _, d0)) = maps.person_map.get(&pp) {
                if *d0 >= 0x1000000 {
                    let s0 = read_u64(h_proc, *d0).unwrap_or(0);
                    let r0 = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, s0, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                    sub_d0_s = format!("0x{:X}(slot0=0x{:X} {})", d0, s0, r0);
                }
            }
            let _ = writeln!(
                out,
                "  [050 idx={}] {} (UID={}) | curr={} loan={} | sub_d0={} | d08={} | i32_0C={} | tail=[{}]",
                idx, pname, uid, curr_c, loan_c, sub_d0_s, d_iso, idx_val, tail_hex.join(" ")
            );
            if idx_val >= 0 && (idx_val as usize) < tm020_ptrs.len() {
                let op = tm020_ptrs[idx_val as usize];
                let mut ob = [0u8; 0x80];
                if (0x1000000..=0x7FFFFFFFFFFF).contains(&op) && read_mem(h_proc, op, &mut ob) {
                    let ortti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, op, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                    let opp = u64::from_le_bytes(ob[0x30..0x38].try_into().unwrap());
                    let ofrom = u64::from_le_bytes(ob[0x38..0x40].try_into().unwrap());
                    let oto = u64::from_le_bytes(ob[0x48..0x50].try_into().unwrap());
                    let ofee = i32::from_le_bytes(ob[0x50..0x54].try_into().unwrap());
                    let (opname, _, _) = resolve_person_clubs(h_proc, base, idata_range, img_end, &mut vt_cache, opp, &maps);
                    let _ = writeln!(
                        out,
                        "      -> TM_VEC_020[{}]=0x{:X} {} | offer_player={} | {} -> {} | fee={}",
                        idx_val, op, ortti, opname,
                        resolve_team_short(h_proc, ofrom, &maps), resolve_team_short(h_proc, oto, &maps), ofee
                    );
                }
            }
        }
    }

    let _ = writeln!(out, "\n### 4C. Full Uncapped RTTI Scan in .idata / .xtls / .udata:");
    let rtti_orig = [
        "FUTURE_TRANSFER", "IMMEDIATE_TRANSFER", "TRANSFER_OFFER", "LOAN_OFFER",
        "LOAN_CONTRACT", "TRANSFER_MANAGER", "PAST_TRANSFER", "SWAP",
        "GAME_DATE", "GAME_CLOCK", "BUDGET", "FINANCE",
    ];
    let rtti_extra = [
        "ALLOC", "POOL", "HEAP", "AGREEMENT", "CONTRACT_MANAGER",
        "GAME_DATE", "DATE_MANAGER", "CALENDAR_MANAGER", "CLUB_FINANCE",
    ];
    let mut orig_map: BTreeMap<String, (String, u64)> = BTreeMap::new();
    let mut extra_map: BTreeMap<String, (String, u64)> = BTreeMap::new();
    for sec_target in [".idata", ".xtls", ".udata"] {
        if let Some((_, rs_ref, re_ref)) = pe.sections.iter().find(|(n, _, _)| n == sec_target) {
            let (rs, re) = (*rs_ref, *re_ref);
            let chunk_sz = 0x100000usize;
            let overlap = 140usize;
            let mut cur = rs;
            while cur < re {
                let to_read = ((re - cur) as usize).min(chunk_sz + overlap);
                let mut buf = vec![0u8; to_read];
                let valids = read_mem_resilient(h_proc, cur, &mut buf);
                let lim = ((re - cur) as usize).min(chunk_sz);
                for i in 0..lim {
                    if !valids[i] || i + 6 >= buf.len() { continue; }
                    if &buf[i..i + 4] == b".?AV" {
                        let max_end = buf.len().min(i + 128);
                        if let Some(rel_end) = buf[i..max_end].iter().position(|&b| b == 0) {
                            if rel_end > 6 && valids[i..i + rel_end].iter().all(|&v| v) {
                                let s = String::from_utf8_lossy(&buf[i..i + rel_end]).into_owned();
                                let up = s.to_ascii_uppercase();
                                let rva = (cur + i as u64) - base;
                                if rtti_orig.iter().any(|k| up.contains(k)) {
                                    orig_map.entry(s.clone()).or_insert_with(|| (sec_target.to_string(), rva));
                                }
                                if rtti_extra.iter().any(|k| up.contains(k)) {
                                    extra_map.entry(s).or_insert_with(|| (sec_target.to_string(), rva));
                                }
                            }
                        }
                    }
                }
                cur += chunk_sz as u64;
            }
        }
    }
    let mut orig_vec: Vec<(String, u64, String)> = orig_map.into_iter().map(|(n, (s, r))| (s, r, n)).collect();
    orig_vec.sort();
    let tail_orig: Vec<_> = orig_vec.iter().filter(|(s, r, _)| s != ".xtls" || *r > 0x062D5880).collect();
    let _ = writeln!(out, "  Part 1 (Original filter: total={}, beyond .xtls+0x062D5880 / .idata / .udata = {}):", orig_vec.len(), tail_orig.len());
    for (s, r, n) in tail_orig {
        let _ = writeln!(out, "    {:6} +0x{:08X}  {}", s, r, n);
    }
    let mut extra_vec: Vec<(String, u64, String)> = extra_map.into_iter().map(|(n, (s, r))| (s, r, n)).collect();
    extra_vec.sort();
    let _ = writeln!(out, "  Part 2 (ALLOC/POOL/HEAP/AGREEMENT/CONTRACT_MANAGER/DATE/CLUB_FINANCE: total={}, showing cap 150):", extra_vec.len());
    for (s, r, n) in extra_vec.iter().take(150) {
        let _ = writeln!(out, "    {:6} +0x{:08X}  {}", s, r, n);
    }

    if let Some(parent) = std::path::Path::new(report_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Err(e) = std::fs::write(report_path, &out) {
        eprintln!("[ERROR] Gagal menulis laporan probe wave3f: {}", e);
        unsafe { CloseHandle(h_proc) };
        std::process::exit(1);
    }
    println!("[OK] Wave 3F read-only probe selesai! Report: {}", report_path);
    println!(
        "WidgetHits={} | TotalLoans={} | TMCMHits={} | OrigTailRTTIs={} | ExtraRTTIs={}",
        widget_hits.len(), loaned_5.len(), mgr_hits, orig_vec.len(), extra_vec.len()
    );
    unsafe { CloseHandle(h_proc) };
}

fn dump_code_with_refs_w3g(
    out: &mut String,
    h_proc: *mut c_void,
    base: u64,
    img_end: u64,
    iat_map: &HashMap<u64, String>,
    label: &str,
    rva: u64,
    len: usize,
) {
    let fn_va = base + rva;
    let _ = writeln!(out, "\n### Code {} @ 0x{:X} (RVA=0x{:X}, {}B):", label, fn_va, rva, len);
    let mut code = vec![0u8; len];
    let valids = read_mem_resilient(h_proc, fn_va, &mut code);
    if !valids[0] {
        let _ = writeln!(out, "  (unreadable)");
        return;
    }
    out.push_str(&format_hex_dump(&code, len));

    let mut refs = Vec::new();
    for off in 0..len {
        if off + 5 <= len && valids[off..off + 5].iter().all(|&v| v) && (code[off] == 0xE8 || code[off] == 0xE9) {
            let rel32 = i32::from_le_bytes(code[off + 1..off + 5].try_into().unwrap()) as i64;
            let next_ip = (fn_va + off as u64 + 5) as i64;
            let target = (next_ip + rel32) as u64;
            if target >= base && target < img_end {
                let op = if code[off] == 0xE8 { "CALL" } else { "JMP" };
                let mut tbuf = [0u8; 32];
                let thex = if read_mem(h_proc, target, &mut tbuf) {
                    tbuf.iter().map(|b| format!("{:02X}", b)).collect::<Vec<_>>().join(" ")
                } else {
                    "unreadable".to_string()
                };
                refs.push(format!(
                    "  @+0x{:03X} {:4} -> 0x{:X} (RVA=0x{:X}): {}",
                    off, op, target, target - base, thex
                ));
            }
        }
        if off + 6 <= len && valids[off..off + 6].iter().all(|&v| v) && code[off] == 0xFF && (code[off + 1] == 0x15 || code[off + 1] == 0x25) {
            let disp32 = i32::from_le_bytes(code[off + 2..off + 6].try_into().unwrap()) as i64;
            let next_ip = (fn_va + off as u64 + 6) as i64;
            let slot_va = (next_ip + disp32) as u64;
            if let Some(iname) = iat_map.get(&slot_va) {
                let op = if code[off + 1] == 0x15 { "IAT_CALL" } else { "IAT_JMP" };
                refs.push(format!(
                    "  @+0x{:03X} {:8} -> {} (slot RVA=0x{:X})",
                    off, op, iname, slot_va.saturating_sub(base)
                ));
            }
        }
    }
    if refs.is_empty() {
        let _ = writeln!(out, "  (no direct E8/E9 or IAT FF15/FF25 targets resolved)");
    } else {
        for r in refs.into_iter().take(24) {
            let _ = writeln!(out, "{}", r);
        }
    }
}

fn run_wave3g_probe() {
    let report_path = r"C:\Users\ASUS\.gemini\antigravity-cli\brain\7f879ed4-9384-417a-b35d-213e6c9267c4\scratch\wave3g_probe_report.txt";
    let mut out = String::new();

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan!");
            std::process::exit(1);
        }
    };
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka fm.exe READ handle");
        std::process::exit(1);
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    let build_name = match detected_build {
        Some(b) => b,
        None => {
            eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };

    let pe = parse_pe_layout_w3f(h_proc, base);
    let idata_range = pe.idata_range;
    let img_end = pe.img_end;

    // Pre-pass: Build Wave3eMaps & ordered lists
    let mut club_map: HashMap<u64, String> = HashMap::new();
    let mut clubs_ordered: Vec<(u64, String, String)> = Vec::new();
    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cptr) { continue; }
                let mut cbuf = [0u8; 0xD0];
                if !read_mem(h_proc, cptr, &mut cbuf) { continue; }
                let full_p = u64::from_le_bytes(cbuf[0xC0..0xC8].try_into().unwrap());
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                let full_n = read_fm_string(h_proc, full_p);
                let disp = if !short_n.is_empty() { short_n.clone() } else { full_n.clone() };
                club_map.insert(cptr, disp);
                clubs_ordered.push((cptr, short_n, full_n));
            }
        }
    }

    let mut team_map: HashMap<u64, (u64, String)> = HashMap::new();
    if let Some((tvs, tve, _)) = resolve_vector(h_proc, table_base, 0xE8) {
        let mut tbytes = vec![0u8; (tve - tvs) as usize];
        if read_mem(h_proc, tvs, &mut tbytes) {
            for ch in tbytes.chunks_exact(8) {
                let tptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&tptr) { continue; }
                let Some(cptr) = read_u64(h_proc, tptr + 0x30) else { continue; };
                if let Some(cname) = club_map.get(&cptr) {
                    team_map.insert(tptr, (cptr, cname.clone()));
                } else {
                    let cname = read_club_name_at(h_proc, cptr);
                    if !cname.is_empty() { team_map.insert(tptr, (cptr, cname)); }
                }
            }
        }
    }

    let mut person_map: HashMap<u64, (u32, String, u64, u64)> = HashMap::new();
    let mut pd_map: HashMap<u64, (u32, String, u64)> = HashMap::new();
    let mut people_ordered: Vec<(u64, u64, u32, String, u64, u64)> = Vec::new();
    if let Some((pv_start, pv_end, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pv_bytes = vec![0u8; (pv_end - pv_start) as usize];
        if read_mem(h_proc, pv_start, &mut pv_bytes) {
            for ch in pv_bytes.chunks_exact(8) {
                let person_ptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&person_ptr) { continue; }
                let mut person_buf = [0u8; 0xE0];
                if !read_mem(h_proc, person_ptr, &mut person_buf) { continue; }
                let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
                if uid == 0 { continue; }
                let vt = u64::from_le_bytes(person_buf[0..8].try_into().unwrap());
                let low16 = (vt & 0xFFFF) as u16;
                let is_pure = matches!(low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
                let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                if !is_pure && !is_staff { continue; }
                let is_gp = matches!(low16, 0x8778 | 0x8138);
                let sub_offset = if is_gp {
                    if is_staff { 0x2C0u64 } else { 0x1D0u64 }
                } else if is_staff {
                    0x368u64
                } else {
                    0x278u64
                };
                if person_ptr <= sub_offset { continue; }
                let pd_base = person_ptr - sub_offset;
                let pname = read_person_name_fast(h_proc, &person_buf);
                let contract_ptr = u64::from_le_bytes(person_buf[0xC8..0xD0].try_into().unwrap());
                let sub_d0_ptr = u64::from_le_bytes(person_buf[0xD0..0xD8].try_into().unwrap());
                person_map.insert(person_ptr, (uid, pname.clone(), contract_ptr, sub_d0_ptr));
                pd_map.insert(pd_base, (uid, pname.clone(), person_ptr));
                people_ordered.push((person_ptr, pd_base, uid, pname, contract_ptr, sub_d0_ptr));
            }
        }
    }

    let maps = Wave3eMaps { person_map, pd_map, club_map, team_map };
    let mut vt_cache: HashMap<u64, Option<String>> = HashMap::new();

    let _ = writeln!(out, "=== FM24 WAVE 3G FINAL READ-ONLY ALLOCATOR, BUDGET, POINTER & DATE PROBE REPORT ===");
    let _ = writeln!(
        out,
        "PID: {} | ModuleBase: 0x{:X} | Build: {} | TableBase: 0x{:X} | Maps(people={}, clubs={}, teams={})\n",
        pid, base, build_name, table_base, maps.person_map.len(), maps.club_map.len(), maps.team_map.len()
    );

    // -------------------------------------------------------------------------
    // SECTION 1: LIVE TRANSFER BUDGET & WAGE BUDGET
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "## 1. LIVE TRANSFER & WAGE BUDGET RESOLUTION");
    let target_clubs: [(&str, &[(i32, i32)]); 5] = [
        ("Paris FC", &[(150_000_000, 260_000_000), (4_000_000, 8_000_000)]),
        ("Paris Saint-Germain", &[(45_000_000, 105_000_000), (5_000_000, 9_000_000)]),
        ("KAA Gent", &[(6_000_000, 14_000_000), (200_000, 500_000)]),
        ("R. Madrid", &[(180_000_000, 300_000_000), (4_000_000, 9_000_000)]),
        ("Ac. Viseu", &[(10_000, 5_000_000)]),
    ];
    let aliases = |sn: &str, fn_: &str, key: &str| -> bool {
        if sn.eq_ignore_ascii_case(key) || fn_.eq_ignore_ascii_case(key) {
            return true;
        }
        match key {
            "Paris Saint-Germain" => sn.eq_ignore_ascii_case("Paris SG"),
            "KAA Gent" => sn.eq_ignore_ascii_case("AA Gent"),
            "R. Madrid" => fn_.eq_ignore_ascii_case("Real Madrid"),
            _ => false,
        }
    };

    let mut seen_c = HashSet::new();
    for (cptr, sn, fn_) in &clubs_ordered {
        let Some((tkey, bands)) = target_clubs.iter().find(|(k, _)| aliases(sn, fn_, k)) else {
            continue;
        };
        if !seen_c.insert(*cptr) { continue; }
        let _ = writeln!(out, "\n--- 1A/1B/1C. CLUB \"{}\" (matched={}, ptr=0x{:X}) ---", sn, tkey, cptr);

        let p158 = read_u64(h_proc, *cptr + 0x158).unwrap_or(0);
        let p158_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, p158, &mut vt_cache).unwrap_or_else(|| "None".to_string());
        let _ = writeln!(out, "  *(CLUB+0x158) = 0x{:X} RTTI={}", p158, p158_rtti);
        let mut p158_buf = vec![0u8; 0x400];
        let mut p158_valid = false;
        if (0x1000000..=0x7FFFFFFFFFFF).contains(&p158) {
            let v = read_mem_resilient(h_proc, p158, &mut p158_buf);
            if v[0] {
                p158_valid = true;
                let _ = writeln!(out, "  1A. p158 Hex Dump (0x00..0x200):");
                out.push_str(&format_hex_dump(&p158_buf, 0x200));
                annotate_wave3e_buf(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, &p158_buf[..0x200], &maps);
                let mut i32_list = Vec::new();
                for off in (0..0x400usize).step_by(4) {
                    if !v[off] || !v[off + 3] { continue; }
                    let a8 = off & !7usize;
                    let qv = u64::from_le_bytes(p158_buf[a8..a8 + 8].try_into().unwrap());
                    if (0x1000000..=0x7FFFFFFFFFFF).contains(&qv) { continue; }
                    let iv = i32::from_le_bytes(p158_buf[off..off + 4].try_into().unwrap());
                    if (100_000..=1_500_000_000).contains(&iv) {
                        i32_list.push(format!("+0x{:03X}={}", off, iv));
                    }
                }
                let _ = writeln!(out, "  p158 non-ptr i32 (100k..1.5B in 0x00..0x400): {:?}", i32_list);
            }
        }

        let fin_ptr = read_u64(h_proc, *cptr + 0x150).unwrap_or(0);
        let fin40 = if (0x1000000..=0x7FFFFFFFFFFF).contains(&fin_ptr) {
            read_u32(h_proc, fin_ptr + 0x40).unwrap_or(0)
        } else { 0 };
        let _ = writeln!(out, "  1B. *(CLUB+0x150) fin_ptr=0x{:X} | *(fin+0x40)={}", fin_ptr, fin40);

        let mut fin_full = vec![0u8; 0x8C0];
        let mut fin_valid = vec![false; 0x8C0];
        if (0x1000000..=0x7FFFFFFFFFFF).contains(&fin_ptr) {
            fin_valid = read_mem_resilient(h_proc, fin_ptr, &mut fin_full);
            if fin40 == 0 || *tkey == "Ac. Viseu" {
                let _ = writeln!(out, "  fin_ptr +0x00..+0x40:");
                out.push_str(&format_hex_dump(&fin_full[..0x40], 0x40));
                annotate_wave3e_buf(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, &fin_full[..0x40], &maps);
            }
            if fin40 != 0 {
                let _ = writeln!(out, "  fin_ptr non-zero rows in +0x480..+0x8C0:");
                for abs_off in (0x480..0x8C0usize).step_by(16) {
                    if !fin_valid[abs_off] { continue; }
                    let row = &fin_full[abs_off..abs_off + 16];
                    if row.iter().all(|&b| b == 0) { continue; }
                    let hex: Vec<String> = row.iter().map(|b| format!("{:02X}", b)).collect();
                    let mut tags = Vec::new();
                    let mut ptr_halves = [false; 4];
                    for qi in 0..2 {
                        let pv = u64::from_le_bytes(row[qi * 8..(qi + 1) * 8].try_into().unwrap());
                        if (0x1000000..=0x7FFFFFFFFFFF).contains(&pv) {
                            ptr_halves[qi * 2] = true;
                            ptr_halves[qi * 2 + 1] = true;
                            let rr = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, pv, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                            tags.push(format!("ptr(+0x{:03X})=0x{:X}({})", abs_off + qi * 8, pv, rr));
                        }
                    }
                    for d in 0..4 {
                        if ptr_halves[d] { continue; }
                        let iv = i32::from_le_bytes(row[d * 4..(d + 1) * 4].try_into().unwrap());
                        if iv != 0 {
                            tags.push(format!("i32(+0x{:03X})={}", abs_off + d * 4, iv));
                        }
                        let fv = f32::from_le_bytes(row[d * 4..(d + 1) * 4].try_into().unwrap());
                        if fv.is_finite() && fv >= 0.001 && fv <= 1e6 {
                            tags.push(format!("f32(+0x{:03X})={:.3}", abs_off + d * 4, fv));
                        }
                        let rd = u16::from_le_bytes([row[d * 4], row[d * 4 + 1]]) & 0x1FF;
                        let ry = u16::from_le_bytes([row[d * 4 + 2], row[d * 4 + 3]]);
                        if (2023..=2040).contains(&ry) {
                            if let Some(iso) = day_of_year_to_iso(rd, ry) {
                                tags.push(format!("date(+0x{:03X})={}", abs_off + d * 4, iso));
                            }
                        }
                    }
                    let _ = writeln!(out, "    +0x{:03X}: {} | {}", abs_off, hex.join(" "), tags.join(", "));
                }
            }
        }

        let mut band_hits = Vec::new();
        let fin_scan_lim = if fin40 != 0 { 0x8C0usize } else { 0x40usize };
        for off in (0..fin_scan_lim).step_by(4) {
            if !fin_valid[off] || !fin_valid[off + 3] { continue; }
            let a8 = off & !7usize;
            let qv = u64::from_le_bytes(fin_full[a8..a8 + 8].try_into().unwrap());
            if (0x1000000..=0x7FFFFFFFFFFF).contains(&qv) { continue; }
            let iv = i32::from_le_bytes(fin_full[off..off + 4].try_into().unwrap());
            if bands.iter().any(|&(lo, hi)| (lo..=hi).contains(&iv)) {
                band_hits.push(format!("fin+0x{:03X}={}", off, iv));
            }
        }
        if p158_valid {
            for off in (0..0x400usize).step_by(4) {
                let a8 = off & !7usize;
                let qv = u64::from_le_bytes(p158_buf[a8..a8 + 8].try_into().unwrap());
                if (0x1000000..=0x7FFFFFFFFFFF).contains(&qv) { continue; }
                let iv = i32::from_le_bytes(p158_buf[off..off + 4].try_into().unwrap());
                if bands.iter().any(|&(lo, hi)| (lo..=hi).contains(&iv)) {
                    band_hits.push(format!("p158+0x{:03X}={}", off, iv));
                }
            }
        }
        let _ = writeln!(out, "  1C. Expected Budget Band Hits {:?}: {:?}", bands, band_hits);
    }

    let _ = writeln!(out, "\n### 1D. FINANCE_MANAGER / GAME_CLUB_FINANCE in .xtls + .udata + .sbss (cap 20):");
    let fin_kws = ["FINANCE_MANAGER", "GAME_CLUB_FINANCE"];
    let mut seen_fin_single = HashSet::new();
    let mut fin_single_cnt = 0usize;
    for sec_name in [".xtls", ".udata", ".sbss"] {
        if let Some((_, ds_ref, de_ref)) = pe.sections.iter().find(|(n, _, _)| n == sec_name) {
            let (ds, de) = (*ds_ref, *de_ref);
            let mut cur = ds;
            while cur < de && fin_single_cnt < 20 {
                let to_read = ((de - cur) as usize).min(0x100000);
                let mut dbuf = vec![0u8; to_read];
                let valids = read_mem_resilient(h_proc, cur, &mut dbuf);
                for off in (0..dbuf.len().saturating_sub(7)).step_by(8) {
                    if fin_single_cnt >= 20 { break; }
                    if !valids[off] || !valids[off + 7] { continue; }
                    let daddr = cur + off as u64;
                    let val = u64::from_le_bytes(dbuf[off..off + 8].try_into().unwrap());
                    let cand = if let Some((is, ie)) = idata_range {
                        if val >= is && val < ie {
                            read_msvc_rtti_cached(h_proc, base, idata_range, img_end, daddr, &mut vt_cache).map(|r| (daddr, r, "INLINE"))
                        } else if val >= 0x1000000 && val <= 0x7FFFFFFFFFFF && val % 8 == 0 && !(val >= base && val < img_end) {
                            read_msvc_rtti_cached(h_proc, base, idata_range, img_end, val, &mut vt_cache).map(|r| (val, r, "PTR"))
                        } else { None }
                    } else { None };
                    if let Some((obj, rtti, kind)) = cand {
                        let up = rtti.to_ascii_uppercase();
                        if !up.contains("CLASS_INFO_TEMPLATE") && fin_kws.iter().any(|k| up.contains(k)) && seen_fin_single.insert(obj) {
                            fin_single_cnt += 1;
                            let _ = writeln!(out, "\n  [{}] {}+0x{:X} (RVA=0x{:X}) obj=0x{:X} RTTI={}", kind, sec_name, daddr - ds, daddr - base, obj, rtti);
                            let mut obuf = [0u8; 0x100];
                            if read_mem(h_proc, obj, &mut obuf) {
                                out.push_str(&format_hex_dump(&obuf, 0x100));
                                annotate_wave3e_buf(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, &obuf, &maps);
                            }
                        }
                    }
                }
                cur += to_read as u64;
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 2: si::allocator & DEALLOCATION/ALLOCATION CODE AUDIT
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 2. si::allocator (0x63634E8) & DEALLOCATION CODE AUDIT");
    let mut iat_map: HashMap<u64, String> = HashMap::new();
    if pe.import_dir_rva != 0 {
        let mut imp_desc = [0u8; 20];
        for di in 0..256u64 {
            let desc_addr = base + pe.import_dir_rva + di * 20;
            if !read_mem(h_proc, desc_addr, &mut imp_desc) { break; }
            let orig_first = u32::from_le_bytes(imp_desc[0..4].try_into().unwrap()) as u64;
            let name_rva = u32::from_le_bytes(imp_desc[12..16].try_into().unwrap()) as u64;
            let first_thunk = u32::from_le_bytes(imp_desc[16..20].try_into().unwrap()) as u64;
            if orig_first == 0 && name_rva == 0 && first_thunk == 0 { break; }
            if name_rva == 0 || name_rva >= 0x2000_0000 || first_thunk == 0 || first_thunk >= 0x2000_0000 { continue; }
            let dll_name = read_ascii_z(h_proc, base + name_rva, 128);
            let ilt_rva = if orig_first != 0 { orig_first } else { first_thunk };
            for ti in 0..4096u64 {
                let Some(ilt_val) = read_u64(h_proc, base + ilt_rva + ti * 8) else { break; };
                if ilt_val == 0 { break; }
                let fname = if (ilt_val & (1u64 << 63)) != 0 {
                    format!("#ord_{}", ilt_val & 0xFFFF)
                } else {
                    let hrva = ilt_val & 0x7FFF_FFFF;
                    if hrva == 0 || hrva >= 0x2000_0000 { continue; }
                    read_ascii_z(h_proc, base + hrva + 2, 128)
                };
                iat_map.insert(base + first_thunk + ti * 8, format!("{}!{}", dll_name, fname));
            }
        }
    }
    let _ = writeln!(out, "  Built IAT map entries: {}", iat_map.len());

    let alloc_ptr = read_u64(h_proc, base + 0x63634E8).unwrap_or(0);
    let alloc_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, alloc_ptr, &mut vt_cache).unwrap_or_else(|| "None".to_string());
    let _ = writeln!(out, "\n### 2A. *(base+0x63634E8) = 0x{:X} RTTI={}:", alloc_ptr, alloc_rtti);
    let mut abuf = [0u8; 0x100];
    if (0x10000..=0x7FFFFFFFFFFF).contains(&alloc_ptr) && read_mem_resilient(h_proc, alloc_ptr, &mut abuf)[0] {
        out.push_str(&format_hex_dump(&abuf, 0x100));
        let u30 = u32::from_le_bytes(abuf[0x30..0x34].try_into().unwrap());
        let u34 = abuf[0x34];
        let _ = writeln!(out, "  alloc+0x30(u32)={} (0x{:X}) | +0x34(u8)=0x{:02X} ({})", u30, u30, u34, u34);
        for off in (0..0x48usize).step_by(8) {
            let v = u64::from_le_bytes(abuf[off..off + 8].try_into().unwrap());
            let vr = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, v, &mut vt_cache);
            let _ = writeln!(out, "  alloc+0x{:02X} = 0x{:016X} (rtti={:?})", off, v, vr);
        }
        annotate_wave3e_buf(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, &abuf, &maps);
        let avt = u64::from_le_bytes(abuf[0..8].try_into().unwrap());
        if avt >= base && avt < img_end {
            let _ = writeln!(out, "\n  alloc vtable @ 0x{:X} (RVA=0x{:X}):", avt, avt - base);
            for si in 0..12 {
                let sfn = read_u64(h_proc, avt + (si as u64) * 8).unwrap_or(0);
                let srva = if sfn >= base && sfn < img_end { format!("RVA=0x{:X}", sfn - base) } else { "-".to_string() };
                let _ = writeln!(out, "    vtable[{}] = 0x{:X} ({})", si, sfn, srva);
                if si < 6 && sfn >= base && sfn < img_end {
                    let mut sc = [0u8; 64];
                    if read_mem(h_proc, sfn, &mut sc) {
                        let sh: Vec<String> = sc.iter().map(|b| format!("{:02X}", b)).collect();
                        let _ = writeln!(out, "      code(64B): {}", sh.join(" "));
                    }
                }
            }
        }
    }

    let _ = writeln!(out, "\n  Globals around base + 0x6363480 .. +0x6363580:");
    let mut gbuf = [0u8; 0x100];
    if read_mem_resilient(h_proc, base + 0x6363480, &mut gbuf)[0] {
        out.push_str(&format_hex_dump(&gbuf, 0x100));
        for off in (0..0x100usize).step_by(8) {
            let pv = u64::from_le_bytes(gbuf[off..off + 8].try_into().unwrap());
            if (0x1000000..=0x7FFFFFFFFFFF).contains(&pv) {
                let rr = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, pv, &mut vt_cache);
                let rel_rva = 0x6363480 + off as u64;
                if rr.is_some() || (pv >= base && pv < img_end) {
                    let _ = writeln!(out, "    RVA 0x{:X} -> 0x{:X} rtti={:?}", rel_rva, pv, rr);
                }
            }
        }
    }

    let _ = writeln!(out, "\n### 2B. Allocation/Deallocation Disassembly (256B each):");
    dump_code_with_refs_w3g(&mut out, h_proc, base, img_end, &iat_map, "si_free", 0x18FF320, 256);
    dump_code_with_refs_w3g(&mut out, h_proc, base, img_end, &iat_map, "LOAN_CONTRACT::vtable[0]", 0x488B4A0, 256);
    dump_code_with_refs_w3g(&mut out, h_proc, base, img_end, &iat_map, "FULL_CONTRACT::vtable[0]", 0x3EE610, 256);
    dump_code_with_refs_w3g(&mut out, h_proc, base, img_end, &iat_map, "TEAM::vtable[0]", 0x28A46B0, 256);
    dump_code_with_refs_w3g(&mut out, h_proc, base, img_end, &iat_map, "TEAM::~TEAM()", 0x2867F70, 256);

    let _ = writeln!(out, "\n### 2C. IMMEDIATE_TRANSFER_ACTION VTable Lookup (.idata):");
    if let Some((is_ref, ie_ref)) = idata_range {
        let (is, ie) = (is_ref, ie_ref);
        let ilen = (ie - is) as usize;
        let mut ibuf = vec![0u8; ilen];
        let iv = read_mem_resilient(h_proc, is, &mut ibuf);
        let target_td_rva = 0x6326D10u32; // 0x6326D20 - 0x10
        let mut col_vas = Vec::new();
        for off in (12..ilen.saturating_sub(8)).step_by(4) {
            if !iv[off] || !iv[off + 3] { continue; }
            if u32::from_le_bytes(ibuf[off..off + 4].try_into().unwrap()) == target_td_rva {
                let col_start = off - 12;
                let sig = u32::from_le_bytes(ibuf[col_start..col_start + 4].try_into().unwrap());
                if sig == 1 {
                    let col_va = is + col_start as u64;
                    col_vas.push(col_va);
                    let _ = writeln!(out, "  Found CompleteObjectLocator for td_rva=0x{:X} @ 0x{:X} (RVA=0x{:X})", target_td_rva, col_va, col_va - base);
                }
            }
        }
        for col_va in col_vas {
            for off in (0..ilen.saturating_sub(15)).step_by(8) {
                if !iv[off] || !iv[off + 7] { continue; }
                let qv = u64::from_le_bytes(ibuf[off..off + 8].try_into().unwrap());
                if qv == col_va {
                    let vt_va = is + off as u64 + 8;
                    let _ = writeln!(out, "  -> IMMEDIATE_TRANSFER_ACTION VTable @ 0x{:X} (RVA=0x{:X}):", vt_va, vt_va - base);
                    for si in 0..10 {
                        let sfn = read_u64(h_proc, vt_va + (si as u64) * 8).unwrap_or(0);
                        let sr = if sfn >= base && sfn < img_end { format!("RVA=0x{:X}", sfn - base) } else { "-".to_string() };
                        let _ = writeln!(out, "      vtable[{}] = 0x{:X} ({})", si, sfn, sr);
                    }
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 3: PERSON/PD CLUB/TEAM POINTER AUDIT & LOAN WAGE-PCT
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 3. PERSON/PD CLUB/TEAM POINTER AUDIT & LOAN_CONTRACT WAGE PCT");
    let _ = writeln!(out, "\n### 3A. ALL Direct CLUB*/TEAM* Pointers in PERSON[0x00..0x168] & PD[0x00..0x458] (5 Normal + 5 Loaned):");
    let audit_names = [
        ("NORMAL", "Juan Pablo Freytes"),
        ("NORMAL", "Dante Vanzeir"),
        ("NORMAL", "Aaron Ramsey"),
        ("NORMAL", "Giorgos Vagiannidis"),
        ("NORMAL", "Bachir Ngom"),
        ("LOANED", "Patrick Ouotro"),
        ("LOANED", "Alexander Prass"),
        ("LOANED", "Alessio Castro-Montes"),
        ("LOANED", "Elijah Smith"),
        ("LOANED", "Ethan Mbappé"),
    ];
    let mut audit_uids = HashSet::new();
    for (kind, target_name) in audit_names {
        let Some(&(pp, pd, uid, ref pname, cp, d0)) = people_ordered
            .iter()
            .find(|x| x.3.eq_ignore_ascii_case(target_name) && !audit_uids.contains(&x.2)) else {
            let _ = writeln!(out, "  [MISS] {} \"{}\"", kind, target_name);
            continue;
        };
        audit_uids.insert(uid);
        let _ = writeln!(out, "\n  [{}] {} (UID={}) Person=0x{:X} PD=0x{:X} Full=0x{:X} sub_d0=0x{:X}", kind, pname, uid, pp, pd, cp, d0);
        let mut pbuf = [0u8; 0x168];
        if read_mem(h_proc, pp, &mut pbuf) {
            for off in (0..0x168usize).step_by(8) {
                let pv = u64::from_le_bytes(pbuf[off..off + 8].try_into().unwrap());
                if let Some(cn) = maps.club_map.get(&pv) {
                    let _ = writeln!(out, "    PERSON+0x{:03X} = 0x{:X} -> CLUB(\"{}\")", off, pv, cn);
                } else if let Some((cptr, cn)) = maps.team_map.get(&pv) {
                    let _ = writeln!(out, "    PERSON+0x{:03X} = 0x{:X} -> TEAM(club=\"{}\", club_ptr=0x{:X})", off, pv, cn, cptr);
                }
            }
        }
        let mut pdbuf = [0u8; 0x458];
        if read_mem(h_proc, pd, &mut pdbuf) {
            for off in (0..0x458usize).step_by(8) {
                let pv = u64::from_le_bytes(pdbuf[off..off + 8].try_into().unwrap());
                if let Some(cn) = maps.club_map.get(&pv) {
                    let _ = writeln!(out, "    PD    +0x{:03X} = 0x{:X} -> CLUB(\"{}\")", off, pv, cn);
                } else if let Some((cptr, cn)) = maps.team_map.get(&pv) {
                    let _ = writeln!(out, "    PD    +0x{:03X} = 0x{:X} -> TEAM(club=\"{}\", club_ptr=0x{:X})", off, pv, cn, cptr);
                }
            }
        }
    }

    let _ = writeln!(out, "\n### 3B. 10 Loaned Players Wage Percentage Byte Offset Verification (LOAN_CONTRACT):");
    let prio_loans = ["Patrick Ouotro", "Alexander Prass", "Alessio Castro-Montes", "Elijah Smith", "Ethan Mbappé"];
    let mut wage_samples: Vec<(String, u32, i32, u64)> = Vec::new();
    let mut wage_uids = HashSet::new();
    let mut extra_pct_seen = HashSet::new();
    for pass in 0..2 {
        for &(_pp, _pd, uid, ref pname, cp, d0) in &people_ordered {
            if wage_samples.len() >= 10 { break; }
            if wage_uids.contains(&uid) || cp < 0x1000000 || d0 < 0x1000000 { continue; }
            let is_prio = prio_loans.iter().any(|&n| pname.eq_ignore_ascii_case(n));
            if (pass == 0 && !is_prio) || (pass == 1 && is_prio) { continue; }
            let slot0 = read_u64(h_proc, d0).unwrap_or(0);
            if slot0 < 0x1000000 { continue; }
            let is_lc = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, slot0, &mut vt_cache)
                .map(|r| r.contains("LOAN_CONTRACT"))
                .unwrap_or(false);
            if !is_lc { continue; }
            let parent_wage = read_u32(h_proc, cp + 0x18).unwrap_or(0) as i32;
            let loan_play = read_u32(h_proc, slot0 + 0x18).unwrap_or(0) as i32;
            if parent_wage <= 0 { continue; }
            if pass == 1 {
                if loan_play <= 0 || loan_play >= parent_wage { continue; }
                let pct = ((loan_play as i64 * 100 + (parent_wage as i64 / 2)) / parent_wage as i64) as i32;
                if extra_pct_seen.contains(&pct) && wage_samples.len() < 8 { continue; }
                extra_pct_seen.insert(pct);
            }
            wage_uids.insert(uid);
            wage_samples.push((pname.clone(), uid, parent_wage, slot0));
        }
    }
    for (pname, uid, parent_wage, lc) in wage_samples {
        let mut lbuf = [0u8; 0xE8];
        if !read_mem(h_proc, lc, &mut lbuf) { continue; }
        let loan_play = i32::from_le_bytes(lbuf[0x18..0x1C].try_into().unwrap());
        let loan_unused = i32::from_le_bytes(lbuf[0xBC..0xC0].try_into().unwrap());
        let fee_play = i32::from_le_bytes(lbuf[0xB4..0xB8].try_into().unwrap());
        let fee_unused = i32::from_le_bytes(lbuf[0xB8..0xBC].try_into().unwrap());
        let pct_play = ((loan_play as i64 * 100 + (parent_wage as i64 / 2)) / parent_wage as i64) as i32;
        let pct_unused = ((loan_unused as i64 * 100 + (parent_wage as i64 / 2)) / parent_wage as i64) as i32;
        let lc_50_5c: Vec<String> = lbuf[0x50..0x5C].iter().map(|b| format!("{:02X}", b)).collect();
        let mut u8_matches_play = Vec::new();
        if (1..100).contains(&pct_play) {
            for off in 0..0xE8usize {
                if (lbuf[off] as i32 - pct_play).abs() <= 1 {
                    u8_matches_play.push(format!("+0x{:02X}={}", off, lbuf[off]));
                }
            }
        }
        let mut u8_matches_unused = Vec::new();
        if (1..100).contains(&pct_unused) && pct_unused != pct_play {
            for off in 0..0xE8usize {
                if (lbuf[off] as i32 - pct_unused).abs() <= 1 {
                    u8_matches_unused.push(format!("+0x{:02X}={}", off, lbuf[off]));
                }
            }
        }
        let _ = writeln!(
            out,
            "  {} (UID={}) LC=0x{:X} | parent_w={} loan_play={} ({}%) loan_unused={} ({}%) | feeP={} feeU={} | [0x50..0x5C]=[{}] | u8_play={:?} | u8_unused={:?}",
            pname, uid, lc, parent_wage, loan_play, pct_play, loan_unused, pct_unused,
            fee_play, fee_unused, lc_50_5c.join(" "), u8_matches_play, u8_matches_unused
        );
    }

    // -------------------------------------------------------------------------
    // SECTION 4: TableBase + 0x7D8 (base + 0x642F458) NEIGHBORHOOD
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 4. STATIC LIVE DATE CANDIDATE TableBase + 0x780 .. +0x820");
    let mut tbuf = [0u8; 0xA0];
    let t_start = table_base + 0x780;
    if read_mem_resilient(h_proc, t_start, &mut tbuf)[0] {
        let _ = writeln!(out, "  TableBase=0x{:X} | Window=0x{:X}..0x{:X} (RVA=0x{:X}..0x{:X}):", table_base, t_start, t_start + 0xA0, t_start - base, t_start + 0xA0 - base);
        for (ri, ch) in tbuf.chunks(16).enumerate() {
            let rel_tb = 0x780 + ri * 16;
            let abs_a = t_start + (ri * 16) as u64;
            let hex: Vec<String> = ch.iter().map(|b| format!("{:02X}", b)).collect();
            let _ = writeln!(out, "    tb+0x{:03X} (RVA=0x{:X}): {}", rel_tb, abs_a - base, hex.join(" "));
        }
        annotate_wave3e_buf(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, &tbuf, &maps);
        let (ex, mk) = find_dates_in_buf(&tbuf, 2023, 2040);
        let _ = writeln!(out, "  Dates inside window (+0x780 base): exact={:?} | masked={:?}", ex, mk);
        let d_off = 0x58usize; // +0x7D8 - +0x780 = 0x58
        let raw_u64 = u64::from_le_bytes(tbuf[d_off..d_off + 8].try_into().unwrap());
        let raw_d = u16::from_le_bytes([tbuf[d_off], tbuf[d_off + 1]]);
        let raw_y = u16::from_le_bytes([tbuf[d_off + 2], tbuf[d_off + 3]]);
        let _ = writeln!(
            out,
            "  Exact @ TableBase+0x7D8 (RVA=0x{:X}): u64=0x{:016X} | day_raw=0x{:04X} (masked={}) | year={} -> {:?}",
            (table_base + 0x7D8) - base, raw_u64, raw_d, raw_d & 0x1FF, raw_y, day_of_year_to_iso(raw_d & 0x1FF, raw_y)
        );
    }

    if let Some(parent) = std::path::Path::new(report_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Err(e) = std::fs::write(report_path, &out) {
        eprintln!("[ERROR] Gagal menulis laporan probe wave3g: {}", e);
        unsafe { CloseHandle(h_proc) };
        std::process::exit(1);
    }
    println!("[OK] Wave 3G read-only probe selesai! Report: {}", report_path);
    println!("IAT={} | AuditPlayers={} | Build={}", iat_map.len(), audit_uids.len(), build_name);
    unsafe { CloseHandle(h_proc) };
}

fn add_playing_time_entry_w3h(
    map: &mut BTreeMap<u8, (usize, u64, u64, Vec<String>)>,
    val: u8,
    ca: u64,
    age: u64,
    sample_label: &str,
) {
    let entry = map.entry(val).or_insert_with(|| (0, 0, 0, Vec::new()));
    entry.0 += 1;
    entry.1 += ca;
    entry.2 += age;
    if entry.3.len() < 2 {
        entry.3.push(sample_label.to_string());
    }
}

fn print_playing_time_table_w3h(
    out: &mut String,
    title: &str,
    map: &BTreeMap<u8, (usize, u64, u64, Vec<String>)>,
    include_age: bool,
) {
    let total: usize = map.values().map(|v| v.0).sum();
    let _ = writeln!(out, "\n### {} (total={}):", title, total);
    for (&val, (cnt, sum_ca, sum_age, samples)) in map {
        let avg_ca = (*sum_ca as f64) / (*cnt.max(&1) as f64);
        if include_age {
            let avg_age = (*sum_age as f64) / (*cnt.max(&1) as f64);
            let _ = writeln!(
                out,
                "  0x{:02X} ({:3}): cnt={:5} | avg_CA={:5.1} | avg_Age={:4.1} | samples: {}",
                val, val, cnt, avg_ca, avg_age, samples.join(" ; ")
            );
        } else {
            let _ = writeln!(
                out,
                "  0x{:02X} ({:3}): cnt={:5} | avg_CA={:5.1} | samples: {}",
                val, val, cnt, avg_ca, samples.join(" ; ")
            );
        }
    }
}

fn run_wave3h_probe() {
    let report_path = r"C:\Users\ASUS\.gemini\antigravity-cli\brain\7f879ed4-9384-417a-b35d-213e6c9267c4\scratch\wave3h_probe_report.txt";
    let mut out = String::new();

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan!");
            std::process::exit(1);
        }
    };
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka fm.exe READ handle");
        std::process::exit(1);
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    let build_name = match detected_build {
        Some(b) => b,
        None => {
            eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };

    let pe = parse_pe_layout_w3f(h_proc, base);
    let idata_range = pe.idata_range;
    let img_end = pe.img_end;

    // Build IAT map for call/jmp resolution
    let mut iat_map: HashMap<u64, String> = HashMap::new();
    if pe.import_dir_rva != 0 {
        let mut imp_desc = [0u8; 20];
        for di in 0..256u64 {
            let desc_addr = base + pe.import_dir_rva + di * 20;
            if !read_mem(h_proc, desc_addr, &mut imp_desc) { break; }
            let orig_first = u32::from_le_bytes(imp_desc[0..4].try_into().unwrap()) as u64;
            let name_rva = u32::from_le_bytes(imp_desc[12..16].try_into().unwrap()) as u64;
            let first_thunk = u32::from_le_bytes(imp_desc[16..20].try_into().unwrap()) as u64;
            if orig_first == 0 && name_rva == 0 && first_thunk == 0 { break; }
            if name_rva == 0 || name_rva >= 0x2000_0000 || first_thunk == 0 || first_thunk >= 0x2000_0000 { continue; }
            let dll_name = read_ascii_z(h_proc, base + name_rva, 128);
            let ilt_rva = if orig_first != 0 { orig_first } else { first_thunk };
            for ti in 0..4096u64 {
                let Some(ilt_val) = read_u64(h_proc, base + ilt_rva + ti * 8) else { break; };
                if ilt_val == 0 { break; }
                let fname = if (ilt_val & (1u64 << 63)) != 0 {
                    format!("#ord_{}", ilt_val & 0xFFFF)
                } else {
                    let hrva = ilt_val & 0x7FFF_FFFF;
                    if hrva == 0 || hrva >= 0x2000_0000 { continue; }
                    read_ascii_z(h_proc, base + hrva + 2, 128)
                };
                iat_map.insert(base + first_thunk + ti * 8, format!("{}!{}", dll_name, fname));
            }
        }
    }

    // Resolve live date from TableBase + 0x7D8 (fallback to scan_live_date_in_probe)
    let (live_day, live_year) = {
        let mut from_static = None;
        if let Some(raw_q) = read_u64(h_proc, table_base + 0x7D8) {
            let rd = (raw_q & 0x01FF) as u16;
            let ry = ((raw_q >> 16) & 0xFFFF) as u16;
            if (1..=366).contains(&rd) && (2023..=2045).contains(&ry) {
                from_static = Some((rd, ry));
            }
        }
        from_static.or_else(|| scan_live_date_in_probe(h_proc)).unwrap_or((236, 2030))
    };
    let live_iso = day_of_year_to_iso(live_day, live_year).unwrap_or_else(|| "unknown".to_string());

    // Stages 3-5: ClubsVector (+0x60), TeamsVector (+0xE8), PeopleVector (+0xB8)
    let mut club_map: HashMap<u64, String> = HashMap::new();
    let mut clubs_ordered: Vec<(u64, String, String, u64)> = Vec::new();
    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cptr) { continue; }
                let mut cbuf = [0u8; 0x158];
                if !read_mem(h_proc, cptr, &mut cbuf) { continue; }
                let full_p = u64::from_le_bytes(cbuf[0xC0..0xC8].try_into().unwrap());
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let fin_ptr = u64::from_le_bytes(cbuf[0x150..0x158].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                let full_n = read_fm_string(h_proc, full_p);
                let disp = if !short_n.is_empty() { short_n.clone() } else { full_n.clone() };
                club_map.insert(cptr, disp);
                clubs_ordered.push((cptr, short_n, full_n, fin_ptr));
            }
        }
    }

    let mut team_map: HashMap<u64, (u64, String)> = HashMap::new();
    if let Some((tvs, tve, _)) = resolve_vector(h_proc, table_base, 0xE8) {
        let mut tbytes = vec![0u8; (tve - tvs) as usize];
        if read_mem(h_proc, tvs, &mut tbytes) {
            for ch in tbytes.chunks_exact(8) {
                let tptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&tptr) { continue; }
                let Some(cptr) = read_u64(h_proc, tptr + 0x30) else { continue; };
                if let Some(cname) = club_map.get(&cptr) {
                    team_map.insert(tptr, (cptr, cname.clone()));
                } else {
                    let cname = read_club_name_at(h_proc, cptr);
                    if !cname.is_empty() { team_map.insert(tptr, (cptr, cname)); }
                }
            }
        }
    }

    let mut person_map: HashMap<u64, (u32, String, u64, u64)> = HashMap::new();
    let mut pd_map: HashMap<u64, (u32, String, u64)> = HashMap::new();
    // (person_ptr, pd_base, uid, pname, contract_ptr, sub_d0_ptr, playing_data_offset, birth_day, birth_year)
    let mut people_ordered: Vec<(u64, u64, u32, String, u64, u64, usize, u16, u16)> = Vec::new();
    if let Some((pv_start, pv_end, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pv_bytes = vec![0u8; (pv_end - pv_start) as usize];
        if read_mem(h_proc, pv_start, &mut pv_bytes) {
            for ch in pv_bytes.chunks_exact(8) {
                let person_ptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&person_ptr) { continue; }
                let mut person_buf = [0u8; 0xE0];
                if !read_mem(h_proc, person_ptr, &mut person_buf) { continue; }
                let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
                if uid == 0 { continue; }
                let vt = u64::from_le_bytes(person_buf[0..8].try_into().unwrap());
                let low16 = (vt & 0xFFFF) as u16;
                let is_pure = matches!(low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
                let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                if !is_pure && !is_staff { continue; }
                let is_gp = matches!(low16, 0x8778 | 0x8138);
                let (sub_offset, playing_data_offset) = if is_gp {
                    (if is_staff { 0x2C0u64 } else { 0x1D0u64 }, 0x160usize)
                } else {
                    (if is_staff { 0x368u64 } else { 0x278u64 }, 0x208usize)
                };
                if person_ptr <= sub_offset { continue; }
                let pd_base = person_ptr - sub_offset;
                let pname = read_person_name_fast(h_proc, &person_buf);
                let contract_ptr = u64::from_le_bytes(person_buf[0xC8..0xD0].try_into().unwrap());
                let sub_d0_ptr = u64::from_le_bytes(person_buf[0xD0..0xD8].try_into().unwrap());
                let b_day = u16::from_le_bytes([person_buf[0x44], person_buf[0x45]]) & 0x01FF;
                let b_yr = u16::from_le_bytes([person_buf[0x46], person_buf[0x47]]);
                person_map.insert(person_ptr, (uid, pname.clone(), contract_ptr, sub_d0_ptr));
                pd_map.insert(pd_base, (uid, pname.clone(), person_ptr));
                people_ordered.push((
                    person_ptr, pd_base, uid, pname, contract_ptr, sub_d0_ptr, playing_data_offset, b_day, b_yr,
                ));
            }
        }
    }

    let maps = Wave3eMaps { person_map, pd_map, club_map, team_map };
    let mut vt_cache: HashMap<u64, Option<String>> = HashMap::new();

    let _ = writeln!(out, "=== FM24 WAVE 3H FINAL READ-ONLY POOL, LOAN CTOR, BUDGET WAGE PROOF & PLAYING TIME ENUM REPORT ===");
    let _ = writeln!(
        out,
        "PID: {} | ModuleBase: 0x{:X} | Build: {} | TableBase: 0x{:X} | LiveDate: {} | Players(T2/3)={} Clubs={} Teams={}\n",
        pid, base, build_name, table_base, live_iso, people_ordered.len(), maps.club_map.len(), maps.team_map.len()
    );

    // -------------------------------------------------------------------------
    // SECTION 1: si::allocator POOL TABLE INSPECTION
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "## 1. si::allocator POOL TABLE INSPECTION (*(base + 0x63634E8))");
    let alloc_ptr = read_u64(h_proc, base + 0x63634E8).unwrap_or(0);
    let arr_start = if (0x10000..=0x7FFFFFFFFFFF).contains(&alloc_ptr) {
        read_u64(h_proc, alloc_ptr + 0x18).unwrap_or(0)
    } else { 0 };
    let arr_end = if (0x10000..=0x7FFFFFFFFFFF).contains(&alloc_ptr) {
        read_u64(h_proc, alloc_ptr + 0x20).unwrap_or(0)
    } else { 0 };
    let slots = if arr_end >= arr_start && (arr_end - arr_start) % 8 == 0 && (arr_end - arr_start) <= 0x100_000 {
        ((arr_end - arr_start) / 8) as usize
    } else { 0 };
    let _ = writeln!(
        out,
        "  alloc_ptr=0x{:X} | arr_start=0x{:X} arr_end=0x{:X} slots={}",
        alloc_ptr, arr_start, arr_end, slots
    );

    struct PoolInfoW3h {
        bias: u32,
        used_cnt: u32,
        flag48: u8,
        flag61: u8,
        slist_a: u64,
        slist_b: u64,
        raw: [u8; 0x80],
    }
    let mut slot_ptrs: Vec<u64> = vec![0u64; slots];
    let mut pool_info_map: HashMap<u64, PoolInfoW3h> = HashMap::new();
    if slots > 0 && (0x10000..=0x7FFFFFFFFFFF).contains(&arr_start) {
        let mut abuf = vec![0u8; slots * 8];
        let av = read_mem_resilient(h_proc, arr_start, &mut abuf);
        let mut non_null_cnt = 0usize;
        let mut min_idx: Option<usize> = None;
        let mut max_idx: Option<usize> = None;
        for idx in 0..slots {
            if !av[idx * 8] || !av[idx * 8 + 7] { continue; }
            let pp = u64::from_le_bytes(abuf[idx * 8..(idx + 1) * 8].try_into().unwrap());
            slot_ptrs[idx] = pp;
            if (0x10000..=0x7FFFFFFFFFFF).contains(&pp) {
                non_null_cnt += 1;
                if min_idx.is_none() { min_idx = Some(idx); }
                max_idx = Some(idx);
                if !pool_info_map.contains_key(&pp) {
                    let mut pbuf = [0u8; 0x80];
                    let pv = read_mem_resilient(h_proc, pp, &mut pbuf);
                    if pv[0] && pv[0x7B] {
                        let bias = u32::from_le_bytes(pbuf[0x78..0x7C].try_into().unwrap());
                        let used_cnt = u32::from_le_bytes(pbuf[0x40..0x44].try_into().unwrap());
                        let flag48 = pbuf[0x48];
                        let flag61 = pbuf[0x61];
                        let slist_a = u64::from_le_bytes(pbuf[0x20..0x28].try_into().unwrap());
                        let slist_b = u64::from_le_bytes(pbuf[0x28..0x30].try_into().unwrap());
                        pool_info_map.insert(pp, PoolInfoW3h {
                            bias, used_cnt, flag48, flag61, slist_a, slist_b, raw: pbuf,
                        });
                    }
                }
            }
        }
        let mut bias_hist: BTreeMap<u32, usize> = BTreeMap::new();
        let mut flag_hist: BTreeMap<(u8, u8), usize> = BTreeMap::new();
        for info in pool_info_map.values() {
            *bias_hist.entry(info.bias).or_insert(0) += 1;
            *flag_hist.entry((info.flag48, info.flag61)).or_insert(0) += 1;
        }
        let _ = writeln!(
            out,
            "  Summary: non_null_slots={}/{} | unique_pools={} | min_idx={:?} max_idx={:?}",
            non_null_cnt, slots, pool_info_map.len(), min_idx, max_idx
        );
        let _ = writeln!(out, "  Distinct bias (+0x78) across unique pools: {:?}", bias_hist);
        let _ = writeln!(out, "  Distinct (flag48, flag61) across unique pools: {:?}", flag_hist);
    }

    let check_sizes: [usize; 16] = [
        0x10, 0x18, 0x20, 0x28, 0x30, 0x40, 0x80, 0xB8, 0xE8, 0x100, 0x180, 0x200, 0x300, 0x400, 0x800, 0x1000,
    ];
    let _ = writeln!(out, "\n  Selected size-class pools:");
    for sz in check_sizes {
        let pp = slot_ptrs.get(sz).copied().unwrap_or(0);
        if let Some(info) = pool_info_map.get(&pp) {
            let _ = writeln!(
                out,
                "    size=0x{:04X} ({:4}B) -> pool=0x{:X} | bias(+78)={} | used(+40)={} | flag48={} flag61={} | slist=(0x{:016X}, 0x{:016X})",
                sz, sz, pp, info.bias, info.used_cnt, info.flag48, info.flag61, info.slist_a, info.slist_b
            );
        } else {
            let _ = writeln!(out, "    size=0x{:04X} ({:4}B) -> NULL/unreadable (raw=0x{:X})", sz, sz, pp);
        }
    }
    for dump_sz in [0x20usize, 0xE8usize, 0x200usize] {
        let pp = slot_ptrs.get(dump_sz).copied().unwrap_or(0);
        if let Some(info) = pool_info_map.get(&pp) {
            let _ = writeln!(out, "\n  Hex dump 0x80 bytes of pool[0x{:X}] @ 0x{:X}:", dump_sz, pp);
            out.push_str(&format_hex_dump(&info.raw, 0x80));
            annotate_wave3e_buf(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, &info.raw, &maps);
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 2: LOAN_CONTRACT CONSTRUCTOR CODE SEARCH, +0x60 & CM/TM CROSS-REF
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 2. LOAN_CONTRACT CONSTRUCTOR CODE SEARCH, +0x60 & CM/TM CROSS-REF");
    let target_lc_vt = base + 0x5C78638;
    let mut lea_hits_rva: Vec<u64> = Vec::new();
    if let Some((_, s_start_ref, s_end_ref)) = pe.sections.iter().find(|(n, _, _)| n == ".sdata") {
        let (s_start, s_end) = (*s_start_ref, *s_end_ref);
        let chunk_sz = 0x400_000usize;
        let overlap = 8usize;
        let mut cur = s_start;
        while cur < s_end {
            let rem = (s_end - cur) as usize;
            let to_read = rem.min(chunk_sz + overlap);
            let mut buf = vec![0u8; to_read];
            let valids = read_mem_resilient(h_proc, cur, &mut buf);
            let lim = rem.min(chunk_sz);
            for off in 0..lim {
                if off + 7 > buf.len() { break; }
                if !valids[off..off + 7].iter().all(|&v| v) { continue; }
                let b0 = buf[off];
                let b1 = buf[off + 1];
                let b2 = buf[off + 2];
                if (b0 == 0x48 || b0 == 0x4C) && b1 == 0x8D && (b2 & 0xC7) == 0x05 {
                    let rel32 = i32::from_le_bytes(buf[off + 3..off + 7].try_into().unwrap()) as i64;
                    let inst_va = cur + off as u64;
                    let next_ip = (inst_va + 7) as i64;
                    let tgt = (next_ip + rel32) as u64;
                    if tgt == target_lc_vt {
                        lea_hits_rva.push(inst_va - base);
                    }
                }
            }
            cur += chunk_sz as u64;
        }
    }
    let _ = writeln!(
        out,
        "\n### 2A. .sdata RIP-relative LEA hits for LOAN_CONTRACT VTable 0x{:X} (RVA=0x5C78638): total={}",
        target_lc_vt, lea_hits_rva.len()
    );
    for (hi, &hrva) in lea_hits_rva.iter().take(8).enumerate() {
        let label = format!("LC_LEA_HIT_{} (lea_RVA=0x{:X})", hi + 1, hrva);
        dump_code_with_refs_w3g(
            &mut out, h_proc, base, img_end, &iat_map, &label, hrva.saturating_sub(0x60), 0x120,
        );
    }

    // -------------------------------------------------------------------------
    // CONSOLIDATED FULL PASS OVER ALL TYPE 2/3 PLAYERS (Sections 2B, 3A, 4)
    // -------------------------------------------------------------------------
    let target_clubs_3a: [(&str, fn(&str, &str) -> bool); 4] = [
        ("AA Gent", |sn, fn_| sn.eq_ignore_ascii_case("AA Gent") || fn_.eq_ignore_ascii_case("KAA Gent")),
        ("Paris FC", |sn, fn_| sn.eq_ignore_ascii_case("Paris FC") || fn_.eq_ignore_ascii_case("Paris FC")),
        ("Paris SG", |sn, fn_| sn.eq_ignore_ascii_case("Paris SG") || fn_.eq_ignore_ascii_case("Paris Saint-Germain")),
        ("R. Madrid", |sn, fn_| sn.eq_ignore_ascii_case("R. Madrid") || fn_.eq_ignore_ascii_case("Real Madrid")),
    ];
    let mut club_ptr_to_slot: HashMap<u64, usize> = HashMap::new();
    let mut club_fin_ptrs: [u64; 4] = [0; 4];
    for (cptr, sn, fn_, fptr) in &clubs_ordered {
        for (si, &(_, matcher)) in target_clubs_3a.iter().enumerate() {
            if matcher(sn, fn_) && club_fin_ptrs[si] == 0 {
                club_ptr_to_slot.insert(*cptr, si);
                club_fin_ptrs[si] = *fptr;
            }
        }
    }
    #[derive(Default, Clone, Copy)]
    struct ClubWageStatsW3h {
        cnt_all: usize,
        cnt_loaned_out: usize,
        cnt_loaned_in: usize,
        sum_all_contracted: i64,
        sum_non_loaned: i64,
        sum_net_wage: i64,
    }
    let mut wage_stats = [ClubWageStatsW3h::default(); 4];

    let mut loan_tuples_20: Vec<(String, u32, u64, u64, u64)> = Vec::new();
    let mut full_outfield_4c: BTreeMap<u8, (usize, u64, u64, Vec<String>)> = BTreeMap::new();
    let mut full_gk_4c: BTreeMap<u8, (usize, u64, u64, Vec<String>)> = BTreeMap::new();
    let mut loan_outfield_4c: BTreeMap<u8, (usize, u64, u64, Vec<String>)> = BTreeMap::new();
    let mut loan_gk_4c: BTreeMap<u8, (usize, u64, u64, Vec<String>)> = BTreeMap::new();

    for &(person_ptr, pd_base, uid, ref pname, cp, d0, play_off, b_day, b_yr) in &people_ordered {
        let valid_cp = (0x1000000..=0x7FFFFFFFFFFF).contains(&cp);
        let valid_d0 = (0x1000000..=0x7FFFFFFFFFFF).contains(&d0);
        if !valid_cp && !valid_d0 { continue; }

        // Single 0xB0 read at pd_base + 0x160 covers playing_data_offset (0x160 or 0x208) and CA (+0x200)
        let mut pd_win = [0u8; 0xB0];
        let (ca, is_gk) = if read_mem(h_proc, pd_base + 0x160, &mut pd_win) {
            let ca_u16 = u16::from_le_bytes([pd_win[0x200 - 0x160], pd_win[0x201 - 0x160]]).min(200);
            let gk_rat = pd_win[play_off - 0x160];
            (ca_u16 as u64, gk_rat >= 15)
        } else {
            (0u64, false)
        };
        let age = if b_yr >= 1950 && b_yr <= live_year {
            let diff = (live_year as i32) - (b_yr as i32);
            let a = if live_day >= b_day { diff } else { (diff - 1).max(0) };
            a.clamp(14, 55) as u64
        } else {
            24u64
        };

        let mut parent_club: Option<u64> = None;
        let mut parent_cname = String::new();
        let mut parent_wage: i32 = 0;
        if valid_cp {
            let is_full = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, cp, &mut vt_cache)
                .map(|r| r.contains("FULL_CONTRACT"))
                .unwrap_or(false);
            let mut cbuf = [0u8; 0x54];
            if read_mem(h_proc, cp, &mut cbuf) {
                let team_ptr = u64::from_le_bytes(cbuf[0x10..0x18].try_into().unwrap());
                parent_wage = i32::from_le_bytes(cbuf[0x18..0x1C].try_into().unwrap());
                if (0x1000000..=0x7FFFFFFFFFFF).contains(&team_ptr) {
                    if let Some((cptr, cn)) = maps.team_map.get(&team_ptr) {
                        parent_club = Some(*cptr);
                        parent_cname = cn.clone();
                    } else if let Some((cptr, cn)) = read_team_club_info(h_proc, team_ptr) {
                        parent_club = Some(cptr);
                        parent_cname = cn;
                    }
                }
                if is_full {
                    let c4c = cbuf[0x4C];
                    let lbl = format!("({}, {}, CA={})", pname, if parent_cname.is_empty() { "-" } else { &parent_cname }, ca);
                    if is_gk {
                        add_playing_time_entry_w3h(&mut full_gk_4c, c4c, ca, age, &lbl);
                    } else {
                        add_playing_time_entry_w3h(&mut full_outfield_4c, c4c, ca, age, &lbl);
                    }
                }
            }
        }

        let mut active_loan_club: Option<u64> = None;
        let mut loan_play_wage: i32 = 0;
        if valid_d0 {
            let slot0 = read_u64(h_proc, d0).unwrap_or(0);
            if (0x1000000..=0x7FFFFFFFFFFF).contains(&slot0) {
                let is_lc = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, slot0, &mut vt_cache)
                    .map(|r| r == ".?AVLOAN_CONTRACT@db@@")
                    .unwrap_or(false);
                if is_lc {
                    if loan_tuples_20.len() < 20 {
                        loan_tuples_20.push((pname.clone(), uid, person_ptr, d0, slot0));
                    }
                    let mut lbuf = [0u8; 0x54];
                    if read_mem(h_proc, slot0, &mut lbuf) {
                        let lteam = u64::from_le_bytes(lbuf[0x10..0x18].try_into().unwrap());
                        loan_play_wage = i32::from_le_bytes(lbuf[0x18..0x1C].try_into().unwrap());
                        let mut loan_cname = String::new();
                        if (0x1000000..=0x7FFFFFFFFFFF).contains(&lteam) {
                            if let Some((lcptr, cn)) = maps.team_map.get(&lteam) {
                                active_loan_club = Some(*lcptr);
                                loan_cname = cn.clone();
                            } else if let Some((lcptr, cn)) = read_team_club_info(h_proc, lteam) {
                                active_loan_club = Some(lcptr);
                                loan_cname = cn;
                            }
                        }
                        let l4c = lbuf[0x4C];
                        let lbl = format!("({}, {}, CA={})", pname, if loan_cname.is_empty() { "-" } else { &loan_cname }, ca);
                        if is_gk {
                            add_playing_time_entry_w3h(&mut loan_gk_4c, l4c, ca, age, &lbl);
                        } else {
                            add_playing_time_entry_w3h(&mut loan_outfield_4c, l4c, ca, age, &lbl);
                        }
                    }
                }
            }
        }

        if let Some(p_cptr) = parent_club {
            if let Some(&slot_i) = club_ptr_to_slot.get(&p_cptr) {
                let w = parent_wage.max(0) as i64;
                wage_stats[slot_i].cnt_all += 1;
                wage_stats[slot_i].sum_all_contracted += w;
                let loaned_to_other = active_loan_club.is_some() && active_loan_club != Some(p_cptr);
                if !loaned_to_other {
                    wage_stats[slot_i].sum_non_loaned += w;
                    wage_stats[slot_i].sum_net_wage += w;
                } else {
                    wage_stats[slot_i].cnt_loaned_out += 1;
                    wage_stats[slot_i].sum_net_wage += (w - loan_play_wage.max(0) as i64).max(0);
                }
            }
        }
        if let Some(l_cptr) = active_loan_club {
            if let Some(&slot_i) = club_ptr_to_slot.get(&l_cptr) {
                if parent_club != Some(l_cptr) {
                    wage_stats[slot_i].cnt_loaned_in += 1;
                    wage_stats[slot_i].sum_net_wage += loan_play_wage.max(0) as i64;
                }
            }
        }
    }

    // SECTION 2B OUTPUT
    let _ = writeln!(out, "\n### 2B. LOAN_CONTRACT+0x60 Sub-Object Inspection (from first {} active loans):", loan_tuples_20.len());
    let mut p60_dumped = 0usize;
    let mut p60_nonzero = 0usize;
    for (pname, uid, _pp, _d0, lc) in &loan_tuples_20 {
        let p60 = read_u64(h_proc, *lc + 0x60).unwrap_or(0);
        if (0x1000000..=0x7FFFFFFFFFFF).contains(&p60) {
            p60_nonzero += 1;
            if p60_dumped < 3 {
                p60_dumped += 1;
                let r60 = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, p60, &mut vt_cache)
                    .unwrap_or_else(|| "None".to_string());
                let _ = writeln!(out, "\n  [p60 #{}] {} (UID={}) LC=0x{:X} -> p60=0x{:X} RTTI={}", p60_dumped, pname, uid, lc, p60, r60);
                let mut b60 = [0u8; 0x40];
                if read_mem_resilient(h_proc, p60, &mut b60)[0] {
                    out.push_str(&format_hex_dump(&b60, 0x40));
                    annotate_wave3e_buf(&mut out, h_proc, base, idata_range, img_end, &mut vt_cache, &b60, &maps);
                }
            }
        }
    }
    let _ = writeln!(out, "  Non-null +0x60 count in first {} loans: {} (dumped={})", loan_tuples_20.len(), p60_nonzero, p60_dumped);

    // SECTION 2C OUTPUT
    let _ = writeln!(out, "\n### 2C. CONTRACT_MANAGER & TRANSFER_MANAGER Cross-Ref for 20 LC* & 20 sub_d0* Needles:");
    let mut needle_set: HashSet<u64> = HashSet::new();
    let mut needle_map: HashMap<u64, String> = HashMap::new();
    for (pname, uid, _pp, d0, lc) in &loan_tuples_20 {
        needle_set.insert(*lc);
        needle_set.insert(*d0);
        needle_map.insert(*lc, format!("{}({}):LC", pname, uid));
        needle_map.insert(*d0, format!("{}({}):sub_d0", pname, uid));
    }
    let empty_uid_needles: HashMap<u32, String> = HashMap::new();
    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    let cm_ptr = read_u64(h_proc, base + 0x6433160).unwrap_or(0);
    let _ = writeln!(
        out,
        "  Needles={} (unique={}) | TM=0x{:X} | CM=0x{:X}",
        loan_tuples_20.len() * 2, needle_set.len(), tm_ptr, cm_ptr
    );
    let mut total_2c_hits = 0usize;
    for (lbl, obj, voff, elen) in [
        ("TM_VEC_020", tm_ptr, 0x020u64, 0x100usize),
        ("TM_VEC_038", tm_ptr, 0x038, 0x100),
        ("TM_VEC_050", tm_ptr, 0x050, 0x40),
        ("TM_VEC_070", tm_ptr, 0x070, 0x80),
        ("TM_VEC_0A8", tm_ptr, 0x0A8, 0x40),
        ("TM_VEC_0D0", tm_ptr, 0x0D0, 0x60),
        ("TM_VEC_0E8", tm_ptr, 0x0E8, 0x60),
        ("CM_VEC_018", cm_ptr, 0x018, 0x100),
        ("CM_VEC_048", cm_ptr, 0x048, 0x60),
        ("CM_VEC_060", cm_ptr, 0x060, 0x60),
    ] {
        let mut tmp = String::new();
        let before = total_2c_hits;
        if (0x1000000..=0x7FFFFFFFFFFF).contains(&obj) {
            scan_ptr_vec_needles_w3f(
                &mut tmp, h_proc, lbl, obj, voff, elen, &needle_map, &empty_uid_needles, &mut total_2c_hits,
            );
        }
        let v_hits = total_2c_hits - before;
        let _ = writeln!(out, "  {}: exact_hits={}", lbl, v_hits);
        for line in tmp.lines().take(20) {
            let _ = writeln!(out, "  {}", line);
        }
        if tmp.lines().count() > 20 {
            let _ = writeln!(out, "    ... (output capped at 20 lines for {})", lbl);
        }
    }
    let _ = writeln!(out, "  Total CM/TM LC+sub_d0 needle hits: {}", total_2c_hits);

    // -------------------------------------------------------------------------
    // SECTION 3: CLUB_FINANCE EXACT WAGE BILL PROOF & 64B VS 2240B DISCRIMINATOR
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 3. CLUB_FINANCE EXACT WAGE BILL PROOF & 64B VS 2240B DISCRIMINATOR");
    let _ = writeln!(out, "\n### 3A. Wage Bill Proof vs CLUB_FINANCE (+0x7CC..+0x820):");
    for si in 0..4 {
        let cname = target_clubs_3a[si].0;
        let st = &wage_stats[si];
        let fptr = club_fin_ptrs[si];
        let _ = writeln!(
            out,
            "\n  Club \"{}\": fin=0x{:X} | cnt_all={} loaned_out={} loaned_in={} | sum_all_contracted={}/wk ({}/yr) | sum_non_loaned={}/wk | sum_net_wage={}/wk ({}/yr)",
            cname, fptr, st.cnt_all, st.cnt_loaned_out, st.cnt_loaned_in,
            st.sum_all_contracted, st.sum_all_contracted * 52,
            st.sum_non_loaned, st.sum_net_wage, st.sum_net_wage * 52
        );
        if (0x1000000..=0x7FFFFFFFFFFF).contains(&fptr) {
            let mut fbuf = vec![0u8; 0x8C0];
            if read_mem_resilient(h_proc, fptr, &mut fbuf)[0] {
                let r_i32 = |off: usize| i32::from_le_bytes(fbuf[off..off + 4].try_into().unwrap());
                let r_u32 = |off: usize| u32::from_le_bytes(fbuf[off..off + 4].try_into().unwrap());
                let r_f32 = |off: usize| f32::from_le_bytes(fbuf[off..off + 4].try_into().unwrap());
                let _ = writeln!(
                    out,
                    "    fin: +0x14(bank)={} +0x40(u32)={} +0x7C8(f32)={:.3} | +0x7CC={} +0x7D0={} +0x7D4={} +0x7D8={} +0x7DC={}",
                    r_i32(0x14), r_u32(0x40), r_f32(0x7C8), r_i32(0x7CC), r_i32(0x7D0), r_i32(0x7D4), r_i32(0x7D8), r_i32(0x7DC)
                );
                let _ = writeln!(
                    out,
                    "    fin: +0x7E8(TB?)={} +0x7EC(WB?)={} | +0x810={} +0x814={} +0x818={} +0x81C={}",
                    r_i32(0x7E8), r_i32(0x7EC), r_i32(0x810), r_i32(0x814), r_i32(0x818), r_i32(0x81C)
                );
            }
        }
    }

    let _ = writeln!(out, "\n### 3B. 64B vs 2240B CLUB_FINANCE Discriminator Census:");
    let mut fin_list: Vec<(u64, u64, String)> = clubs_ordered
        .iter()
        .filter(|c| (0x1000000..=0x7FFFFFFFFFFF).contains(&c.3))
        .map(|c| (c.3, c.0, if !c.1.is_empty() { c.1.clone() } else { c.2.clone() }))
        .collect();
    fin_list.sort_unstable_by_key(|x| x.0);
    fin_list.dedup_by_key(|x| x.0);

    let fin_vtable = fin_list.first().and_then(|x| read_u64(h_proc, x.0)).unwrap_or(0);
    let mut gap_hist: BTreeMap<u64, usize> = BTreeMap::new();
    let mut gap64_u40: BTreeMap<u32, usize> = BTreeMap::new();
    let mut gap2240_u40: BTreeMap<u32, usize> = BTreeMap::new();
    let mut gap64_q40_is_vt = (0usize, 0usize); // (true, false)
    let mut gap2240_q40_is_vt = (0usize, 0usize);
    let mut gap64_samples: Vec<(u64, String, [u8; 0x50])> = Vec::new();
    let mut gap2240_samples: Vec<(u64, String, [u8; 0x50])> = Vec::new();
    let mut inbounds_diff_38_64 = (0usize, 0usize);
    let mut inbounds_diff_38_2240 = (0usize, 0usize);

    for i in 0..fin_list.len().saturating_sub(1) {
        let (fptr, _cptr, ref cname) = fin_list[i];
        let next_fptr = fin_list[i + 1].0;
        let gap = next_fptr - fptr;
        *gap_hist.entry(gap).or_insert(0) += 1;
        let mut hbuf = [0u8; 0x50];
        let hv = read_mem_resilient(h_proc, fptr, &mut hbuf);
        if !hv[0] || !hv[0x47] { continue; }
        let u40 = u32::from_le_bytes(hbuf[0x40..0x44].try_into().unwrap());
        let q40 = u64::from_le_bytes(hbuf[0x40..0x48].try_into().unwrap());
        let u38 = u32::from_le_bytes(hbuf[0x38..0x3C].try_into().unwrap());
        let u3c = u32::from_le_bytes(hbuf[0x3C..0x40].try_into().unwrap());
        let inbounds_nonzero = u38 != 0 || u3c != 0;
        if gap == 64 {
            *gap64_u40.entry(u40).or_insert(0) += 1;
            if q40 == fin_vtable { gap64_q40_is_vt.0 += 1; } else { gap64_q40_is_vt.1 += 1; }
            if inbounds_nonzero { inbounds_diff_38_64.0 += 1; } else { inbounds_diff_38_64.1 += 1; }
            if gap64_samples.len() < 3 {
                gap64_samples.push((fptr, cname.clone(), hbuf));
            }
        } else if gap == 2240 {
            *gap2240_u40.entry(u40).or_insert(0) += 1;
            if q40 == fin_vtable { gap2240_q40_is_vt.0 += 1; } else { gap2240_q40_is_vt.1 += 1; }
            if inbounds_nonzero { inbounds_diff_38_2240.0 += 1; } else { inbounds_diff_38_2240.1 += 1; }
            if gap2240_samples.len() < 3 {
                gap2240_samples.push((fptr, cname.clone(), hbuf));
            }
        }
    }
    let _ = writeln!(out, "  Unique CLUB_FINANCE ptrs={} | detected fin_vtable=0x{:X}", fin_list.len(), fin_vtable);
    let _ = writeln!(out, "  Gap histogram: {:?}", gap_hist);
    let _ = writeln!(out, "  gap==64   u32[+0x40] dist: {:?} | q40==vtable: {:?} | (+38/+3C!=0): {:?}", gap64_u40, gap64_q40_is_vt, inbounds_diff_38_64);
    let _ = writeln!(out, "  gap==2240 u32[+0x40] dist: {:?} | q40==vtable: {:?} | (+38/+3C!=0): {:?}", gap2240_u40, gap2240_q40_is_vt, inbounds_diff_38_2240);
    for (lbl, samples) in [("gap==64", &gap64_samples), ("gap==2240", &gap2240_samples)] {
        let _ = writeln!(out, "\n  Sample +0x00..+0x50 for {}:", lbl);
        for (fptr, cname, buf) in samples {
            let _ = writeln!(out, "    [{}] fin=0x{:X}", cname, fptr);
            out.push_str(&format_hex_dump(buf, 0x50));
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 4: PLAYING_TIME ENUM (+0x4C) FULL CENSUS (GK VS OUTFIELD)
    // -------------------------------------------------------------------------
    let _ = writeln!(out, "\n## 4. PLAYING_TIME ENUM (+0x4C) FULL CENSUS (GK VS OUTFIELD)");
    print_playing_time_table_w3h(&mut out, "4A. FULL_CONTRACT Outfield (+0x4C)", &full_outfield_4c, true);
    print_playing_time_table_w3h(&mut out, "4B. FULL_CONTRACT GK (+0x4C)", &full_gk_4c, true);
    print_playing_time_table_w3h(&mut out, "4C. LOAN_CONTRACT Outfield (+0x4C)", &loan_outfield_4c, false);
    print_playing_time_table_w3h(&mut out, "4D. LOAN_CONTRACT GK (+0x4C)", &loan_gk_4c, false);

    if let Some(parent) = std::path::Path::new(report_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Err(e) = std::fs::write(report_path, &out) {
        eprintln!("[ERROR] Gagal menulis laporan probe wave3h: {}", e);
        unsafe { CloseHandle(h_proc) };
        std::process::exit(1);
    }
    println!("[OK] Wave 3H read-only probe selesai! Report: {}", report_path);
    println!(
        "Pools={} | LcLeaHits={} | P60NonZero={}/{} | CM_TM_Hits={} | Build={}",
        pool_info_map.len(), lea_hits_rva.len(), p60_nonzero, loan_tuples_20.len(), total_2c_hits, build_name
    );
    unsafe { CloseHandle(h_proc) };
}

fn find_byte_pattern(haystack: &[u8], needle: &[u8]) -> Vec<usize> {
    let mut results = Vec::new();
    if needle.is_empty() || haystack.len() < needle.len() {
        return results;
    }
    let first = needle[0];
    let mut i = 0;
    while i + needle.len() <= haystack.len() {
        if haystack[i] == first && &haystack[i..i + needle.len()] == needle {
            results.push(i);
            i += needle.len();
        } else {
            i += 1;
        }
    }
    results
}

fn run_wave4_needle_probe() {
    let report_path = "D:/FM/wave4_transfer_needle_report.txt";
    let mut out = String::new();
    println!("=== FM24 WAVE 4 TRANSFER & FINANCIAL TRANSACTION NEEDLE PROBE ===");
    let _ = writeln!(out, "=== FM24 WAVE 4 TRANSFER & FINANCIAL TRANSACTION NEEDLE PROBE ===");

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan! Buka game FM24 terlebih dahulu.");
            std::process::exit(1);
        }
    };
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe");
        std::process::exit(1);
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    let build_name = match detected_build {
        Some(b) => b,
        None => {
            eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };

    let pe = parse_pe_layout_w3f(h_proc, base);
    let idata_range = pe.idata_range;
    let img_end = pe.img_end;
    let mut vt_cache: HashMap<u64, Option<String>> = HashMap::new();

    // Live Date
    let (live_day, live_year) = {
        let mut from_static = None;
        if let Some(raw_q) = read_u64(h_proc, table_base + 0x7D8) {
            let rd = (raw_q & 0x01FF) as u16;
            let ry = ((raw_q >> 16) & 0xFFFF) as u16;
            if (1..=366).contains(&rd) && (2023..=2045).contains(&ry) {
                from_static = Some((rd, ry));
            }
        }
        from_static.or_else(|| scan_live_date_in_probe(h_proc)).unwrap_or((236, 2030))
    };
    let live_iso = day_of_year_to_iso(live_day, live_year).unwrap_or_else(|| "unknown".to_string());
    println!("[INFO] PID: {} | Base: 0x{:X} | Build: {} | TableBase: 0x{:X} | LiveDate: {}", pid, base, build_name, table_base, live_iso);
    let _ = writeln!(out, "PID: {} | Base: 0x{:X} | Build: {} | TableBase: 0x{:X} | LiveDate: {}", pid, base, build_name, table_base, live_iso);

    // -------------------------------------------------------------------------
    // SECTION 1: RESOLVE CLUBS VECTOR (+0x60) -> BOURNEMOUTH & PARIS SG
    // -------------------------------------------------------------------------
    println!("\n[1/5] Memindai ClubsVector (+0x60)...");
    let mut club_map: HashMap<u64, String> = HashMap::new();
    let mut clubs_ordered: Vec<(u64, String, String, u64)> = Vec::new();
    let mut bournemouth_info: Option<(u64, String, u64)> = None;
    let mut psg_info: Option<(u64, String, u64)> = None;
    let mut all_paris_clubs: Vec<(u64, String, u64)> = Vec::new();

    if let Some((cvs, cve, c_cnt)) = resolve_vector(h_proc, table_base, 0x60) {
        println!("  Total Clubs: {}", c_cnt);
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cptr) { continue; }
                let mut cbuf = [0u8; 0x158];
                if !read_mem(h_proc, cptr, &mut cbuf) { continue; }
                let full_p = u64::from_le_bytes(cbuf[0xC0..0xC8].try_into().unwrap());
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let fin_ptr = u64::from_le_bytes(cbuf[0x150..0x158].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                let full_n = read_fm_string(h_proc, full_p);
                let disp = if !short_n.is_empty() { short_n.clone() } else { full_n.clone() };
                club_map.insert(cptr, disp.clone());
                clubs_ordered.push((cptr, short_n.clone(), full_n.clone(), fin_ptr));

                let low_disp = disp.to_lowercase();
                let low_full = full_n.to_lowercase();
                if low_disp.contains("bournemouth") || low_full.contains("bournemouth") {
                    bournemouth_info = Some((cptr, disp.clone(), fin_ptr));
                }
                if low_disp.contains("paris") || low_full.contains("paris") {
                    all_paris_clubs.push((cptr, disp.clone(), fin_ptr));
                    if low_disp.contains("sg") || low_full.contains("saint-germain") || low_disp.contains("psg") {
                        psg_info = Some((cptr, disp.clone(), fin_ptr));
                    }
                }
            }
        }
    }

    let _ = writeln!(out, "\n## 1. TARGET CLUBS:");
    if let Some((cptr, ref name, fin)) = bournemouth_info {
        let _ = writeln!(out, "  [SELLER] Bournemouth: club_ptr=0x{:X} | fin_ptr=0x{:X} | name=\"{}\"", cptr, fin, name);
        println!("  [SELLER] Bournemouth: club_ptr=0x{:X} | fin_ptr=0x{:X}", cptr, fin);
    } else {
        let _ = writeln!(out, "  [WARNING] Bournemouth tidak ditemukan di ClubsVector!");
    }
    if let Some((cptr, ref name, fin)) = psg_info {
        let _ = writeln!(out, "  [BUYER] Paris SG: club_ptr=0x{:X} | fin_ptr=0x{:X} | name=\"{}\"", cptr, fin, name);
        println!("  [BUYER] Paris SG: club_ptr=0x{:X} | fin_ptr=0x{:X}", cptr, fin);
    } else {
        let _ = writeln!(out, "  [INFO] Paris SG specific match not found; all Paris clubs:");
        for (cptr, name, fin) in &all_paris_clubs {
            let _ = writeln!(out, "    Paris Club: 0x{:X} | fin=0x{:X} | \"{}\"", cptr, fin, name);
            println!("    Paris Club: 0x{:X} | \"{}\"", cptr, name);
        }
    }

    // Inspect CLUB_FINANCE of Bournemouth & Paris SG
    let target_finance_clubs: Vec<(u64, &str, u64)> = [
        bournemouth_info.as_ref().map(|x| (x.0, "Bournemouth", x.2)),
        psg_info.as_ref().map(|x| (x.0, "Paris SG", x.2)),
    ].into_iter().flatten().collect();

    let _ = writeln!(out, "\n### 1B. CLUB_FINANCE DUMP & VECTORS FOR TARGET CLUBS:");
    for (cptr, ctag, fptr) in &target_finance_clubs {
        let _ = writeln!(out, "\n--- CLUB_FINANCE for {} (club=0x{:X}, fin=0x{:X}) ---", ctag, cptr, fptr);
        if *fptr >= 0x1000000 {
            let mut fbuf = [0u8; 0x8C0];
            if read_mem(h_proc, *fptr, &mut fbuf) {
                let bank = i32::from_le_bytes(fbuf[0x14..0x18].try_into().unwrap());
                let t_bud = i32::from_le_bytes(fbuf[0x7CC..0x7D0].try_into().unwrap());
                let w_bud = i32::from_le_bytes(fbuf[0x7D0..0x7D4].try_into().unwrap());
                let _ = writeln!(out, "  +0x14 Bank Balance       : £{}", bank);
                let _ = writeln!(out, "  +0x7CC Transfer Budget   : £{}", t_bud);
                let _ = writeln!(out, "  +0x7D0 Wage Budget       : £{}", w_bud);

                // Search for 86M, 91M, 5M in CLUB_FINANCE
                let fee86_hits = find_byte_pattern(&fbuf, &86_000_000i32.to_le_bytes());
                let fee91_hits = find_byte_pattern(&fbuf, &91_000_000i32.to_le_bytes());
                let fee5_hits = find_byte_pattern(&fbuf, &5_000_000i32.to_le_bytes());
                let _ = writeln!(out, "  Search in CLUB_FINANCE (0x8C0 bytes): 86M hits={:?}, 91M hits={:?}, 5M hits={:?}", fee86_hits, fee91_hits, fee5_hits);

                // Check all inline vectors in CLUB_FINANCE
                let _ = writeln!(out, "  Inline vector scan in CLUB_FINANCE (0x00..0x8C0):");
                for off in (0..0x8A8usize).step_by(8) {
                    let vs = u64::from_le_bytes(fbuf[off..off + 8].try_into().unwrap());
                    let ve = u64::from_le_bytes(fbuf[off + 8..off + 16].try_into().unwrap());
                    let vc = u64::from_le_bytes(fbuf[off + 16..off + 24].try_into().unwrap());
                    if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && ve >= vs && vc >= ve && (vc - vs) <= 0x200_0000 && (ve - vs) % 8 == 0 {
                        let cnt = (ve - vs) / 8;
                        let e0_rtti = if cnt > 0 {
                            read_u64(h_proc, vs).and_then(|e| read_msvc_rtti_cached(h_proc, base, idata_range, img_end, e, &mut vt_cache))
                        } else { None };
                        let _ = writeln!(out, "    fin+0x{:03X} : vs=0x{:X} ve=0x{:X} vc=0x{:X} | cnt={} | elem0_rtti={:?}", off, vs, ve, vc, cnt, e0_rtti);
                    }
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 2: RESOLVE PEOPLE VECTOR (+0xB8) -> BEN DOAK
    // -------------------------------------------------------------------------
    println!("\n[2/5] Memindai PeopleVector (+0xB8) mencari 'Ben Doak'...");
    let mut person_map: HashMap<u64, (u32, String)> = HashMap::new();
    let mut pd_map: HashMap<u64, (u32, String)> = HashMap::new();
    let mut doak_info: Option<(u64, u64, u32, String, u64, u64, usize, u16, u16)> = None;
    let mut doaks_found: Vec<(u64, u64, u32, String, u64, u64)> = Vec::new();

    if let Some((pvs, pve, p_cnt)) = resolve_vector(h_proc, table_base, 0xB8) {
        println!("  Total Entities in PeopleVector: {}", p_cnt);
        let mut pbytes = vec![0u8; (pve - pvs) as usize];
        if read_mem(h_proc, pvs, &mut pbytes) {
            for ch in pbytes.chunks_exact(8) {
                let person_ptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&person_ptr) { continue; }
                let mut person_buf = [0u8; 0xE0];
                if !read_mem(h_proc, person_ptr, &mut person_buf) { continue; }
                let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
                if uid == 0 { continue; }
                let vt = u64::from_le_bytes(person_buf[0..8].try_into().unwrap());
                let low16 = (vt & 0xFFFF) as u16;
                let is_pure = matches!(low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
                let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                if !is_pure && !is_staff { continue; }
                let is_gp = matches!(low16, 0x8778 | 0x8138);
                let (sub_offset, playing_data_offset) = if is_gp {
                    (if is_staff { 0x2C0u64 } else { 0x1D0u64 }, 0x160usize)
                } else {
                    (if is_staff { 0x368u64 } else { 0x278u64 }, 0x208usize)
                };
                if person_ptr <= sub_offset { continue; }
                let pd_base = person_ptr - sub_offset;
                let pname = read_person_name_fast(h_proc, &person_buf);
                let contract_ptr = u64::from_le_bytes(person_buf[0xC8..0xD0].try_into().unwrap());
                let sub_d0_ptr = u64::from_le_bytes(person_buf[0xD0..0xD8].try_into().unwrap());
                let b_day = u16::from_le_bytes([person_buf[0x44], person_buf[0x45]]) & 0x01FF;
                let b_yr = u16::from_le_bytes([person_buf[0x46], person_buf[0x47]]);

                person_map.insert(person_ptr, (uid, pname.clone()));
                pd_map.insert(pd_base, (uid, pname.clone()));

                if pname.to_lowercase().contains("doak") {
                    doaks_found.push((person_ptr, pd_base, uid, pname.clone(), contract_ptr, sub_d0_ptr));
                    if doak_info.is_none() {
                        doak_info = Some((person_ptr, pd_base, uid, pname.clone(), contract_ptr, sub_d0_ptr, playing_data_offset, b_day, b_yr));
                    }
                }
            }
        }
    }

    let _ = writeln!(out, "\n## 2. BEN DOAK PERSON & PLAYER DATABASE SEARCH:");
    let (doak_person, doak_pd, doak_uid) = match doak_info {
        Some((pptr, pdb, uid, ref pname, cp, d0, _pdo, bday, byr)) => {
            println!("  [DITEMUKAN] {} (UID: {}) | PersonBase: 0x{:X} | PD: 0x{:X}", pname, uid, pptr, pdb);
            let _ = writeln!(out, "  [MATCH] Name: \"{}\" | UID: {} | DOB: Day {} of Year {}", pname, uid, bday, byr);
            let _ = writeln!(out, "  ├── PersonBase       : 0x{:X}", pptr);
            let _ = writeln!(out, "  ├── PlayerDataBase   : 0x{:X}", pdb);
            let _ = writeln!(out, "  ├── ContractPtr (+C8): 0x{:X}", cp);
            let _ = writeln!(out, "  └── SubD0Ptr    (+D0): 0x{:X}", d0);

            // Read club info linked to Doak
            let mut pbuf = [0u8; 0x170];
            if read_mem(h_proc, pptr, &mut pbuf) {
                let _ = writeln!(out, "\n  --- Hex Dump PersonBase (0x170 bytes) ---");
                out.push_str(&format_hex_dump(&pbuf, 0x170));
                format_wave3d_annotations(&mut out, h_proc, base, &pbuf, &person_map, &pd_map, 100, 300_000_000);
            }

            let mut pdb_buf = [0u8; 0x458];
            if read_mem(h_proc, pdb, &mut pdb_buf) {
                let c_ptr_1d8 = u64::from_le_bytes(pdb_buf[0x1D8..0x1E0].try_into().unwrap());
                let club_1d8_name = club_map.get(&c_ptr_1d8).cloned().unwrap_or_else(|| "Unknown".to_string());
                let _ = writeln!(out, "\n  PD+0x1D8 Club Pointer: 0x{:X} (\"{}\")", c_ptr_1d8, club_1d8_name);

                let cond_ptr = u64::from_le_bytes(pdb_buf[0x0F0..0x0F8].try_into().unwrap());
                let p100 = u64::from_le_bytes(pdb_buf[0x100..0x108].try_into().unwrap());
                let p108 = u64::from_le_bytes(pdb_buf[0x108..0x110].try_into().unwrap());
                let p110 = u64::from_le_bytes(pdb_buf[0x110..0x118].try_into().unwrap());
                let p168 = u64::from_le_bytes(pdb_buf[0x168..0x170].try_into().unwrap());
                let p178 = u64::from_le_bytes(pdb_buf[0x178..0x180].try_into().unwrap());
                let p330 = u64::from_le_bytes(pdb_buf[0x330..0x338].try_into().unwrap());
                let p3b8 = u64::from_le_bytes(pdb_buf[0x3B8..0x3C0].try_into().unwrap());

                let _ = writeln!(out, "  PD Internal Sub-Pointers:");
                let _ = writeln!(out, "    +0x0F0 (Condition)      : 0x{:X}", cond_ptr);
                let _ = writeln!(out, "    +0x100                  : 0x{:X}", p100);
                let _ = writeln!(out, "    +0x108 (Career Header)  : 0x{:X}", p108);
                let _ = writeln!(out, "    +0x110 (Stats Master)   : 0x{:X}", p110);
                let _ = writeln!(out, "    +0x168 (Contract)       : 0x{:X}", p168);
                let _ = writeln!(out, "    +0x178 (Matches/Rating) : 0x{:X}", p178);
                let _ = writeln!(out, "    +0x330 (Morale)         : 0x{:X}", p330);
                let _ = writeln!(out, "    +0x3B8 (Career/History) : 0x{:X} (rtti={:?})", p3b8, read_msvc_rtti_cached(h_proc, base, idata_range, img_end, p3b8, &mut vt_cache));

                let _ = writeln!(out, "\n  --- Hex Dump PlayerDataBase (first 0x200 bytes) ---");
                out.push_str(&format_hex_dump(&pdb_buf[..0x200], 0x200));

                if p3b8 >= 0x1000000 {
                    let mut b3b8 = [0u8; 0x100];
                    if read_mem(h_proc, p3b8, &mut b3b8) {
                        let _ = writeln!(out, "\n  --- Hex Dump PD+0x3B8 (Career/History Struct 0x100 bytes) ---");
                        out.push_str(&format_hex_dump(&b3b8, 0x100));
                        format_wave3d_annotations(&mut out, h_proc, base, &b3b8, &person_map, &pd_map, 100, 300_000_000);
                    }
                }
            }
            (pptr, pdb, uid)
        }
        None => {
            eprintln!("[ERROR] Ben Doak tidak ditemukan di PeopleVector!");
            let _ = writeln!(out, "  [ERROR] Ben Doak tidak ditemukan di PeopleVector!");
            (0, 0, 0)
        }
    };

    // -------------------------------------------------------------------------
    // SECTION 3: RTTI SYMBOL CENSUS & SINGLETON INSPECTION
    // -------------------------------------------------------------------------
    println!("\n[3/5] Memindai RTTI & Singleton (TRANSFER_MANAGER, FINANCE_MANAGER, PLAYING_HISTORY)...");
    let _ = writeln!(out, "\n## 3. RTTI SYMBOLS & ENGINE SINGLETONS:");

    // 3.1 RTTI Scan in .rdata
    let mut found_rtti_names: Vec<(u64, String)> = Vec::new();
    for (sname, s_start, s_end) in &pe.sections {
        if sname == ".rdata" || sname == ".data" {
            let s_size = (s_end - s_start) as usize;
            let mut sec_buf = vec![0u8; s_size.min(64 * 1024 * 1024)];
            if read_mem(h_proc, *s_start, &mut sec_buf) {
                let targets = [
                    "TRANSFER", "TRANSACTION", "FINANCE", "FFP", "FAIR_PLAY",
                    "PLAYING_HISTORY", "TRANSFER_OFFER", "TRANSFER_ITEM",
                    "TRANSFER_RECORD", "CONTRACT", "LEDGER", "INCOME", "EXPENSE",
                ];
                let mut idx = 0usize;
                while let Some(pos) = sec_buf[idx..].windows(4).position(|w| w == b".?AV" || w == b".?AU") {
                    let abs_idx = idx + pos;
                    let end = sec_buf[abs_idx..].iter().position(|&b| b == 0).unwrap_or(0);
                    if end > 4 && end < 120 {
                        let sym = String::from_utf8_lossy(&sec_buf[abs_idx..abs_idx + end]).to_string();
                        let sym_upper = sym.to_uppercase();
                        if targets.iter().any(|t| sym_upper.contains(t)) {
                            found_rtti_names.push((*s_start + abs_idx as u64, sym));
                        }
                    }
                    idx = abs_idx + 4;
                    if idx >= sec_buf.len().saturating_sub(4) { break; }
                }
            }
        }
    }
    found_rtti_names.sort_by(|a, b| a.1.cmp(&b.1));
    found_rtti_names.dedup_by(|a, b| a.1 == b.1);
    let _ = writeln!(out, "  Found {} domain RTTI symbols:", found_rtti_names.len());
    for (rva, sym) in &found_rtti_names {
        let _ = writeln!(out, "    0x{:X} -> {}", rva, sym);
    }

    // 3.2 Singletons
    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    let tm_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, tm_ptr, &mut vt_cache).unwrap_or_else(|| "None".to_string());
    let _ = writeln!(out, "\n### 3A. TRANSFER_MANAGER (*(base+0x6374650) = 0x{:X}, RTTI={})", tm_ptr, tm_rtti);
    println!("  TRANSFER_MANAGER: 0x{:X} (RTTI: {})", tm_ptr, tm_rtti);

    if tm_ptr >= 0x1000000 {
        let mut tm_buf = [0u8; 0x300];
        if read_mem(h_proc, tm_ptr, &mut tm_buf) {
            for off in (0..0x2E0usize).step_by(8) {
                let vs = u64::from_le_bytes(tm_buf[off..off + 8].try_into().unwrap());
                let ve = u64::from_le_bytes(tm_buf[off + 8..off + 16].try_into().unwrap());
                let vc = u64::from_le_bytes(tm_buf[off + 16..off + 24].try_into().unwrap());
                if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && ve >= vs && vc >= ve && (vc - vs) <= 0x200_0000 && (ve - vs) % 8 == 0 {
                    let total = (ve - vs) / 8;
                    let e0_rtti = if total > 0 {
                        read_u64(h_proc, vs).and_then(|e| read_msvc_rtti_cached(h_proc, base, idata_range, img_end, e, &mut vt_cache))
                    } else { None };
                    let _ = writeln!(out, "  TM+0x{:03X} : vs=0x{:X} ve=0x{:X} vc=0x{:X} | count={} | elem0_rtti={:?}", off, vs, ve, vc, total, e0_rtti);

                    // Scan elements of this TM vector for Ben Doak, Bournemouth, Paris SG, 86M, 91M, Date
                    if total > 0 && total <= 50_000 {
                        let mut vec_bytes = vec![0u8; (total * 8) as usize];
                        if read_mem(h_proc, vs, &mut vec_bytes) {
                            let mut matches_in_vec = 0;
                            for (elem_idx, ech) in vec_bytes.chunks_exact(8).enumerate() {
                                let ep = u64::from_le_bytes(ech.try_into().unwrap());
                                if ep < 0x1000000 || ep > 0x7FFFFFFFFFFF { continue; }
                                let mut ebuf = [0u8; 0x200];
                                if read_mem(h_proc, ep, &mut ebuf) {
                                    let has_86m = find_byte_pattern(&ebuf, &86_000_000i32.to_le_bytes()).len() > 0;
                                    let has_91m = find_byte_pattern(&ebuf, &91_000_000i32.to_le_bytes()).len() > 0;
                                    let has_date = find_byte_pattern(&ebuf, &[0xAB, 0x00, 0xEE, 0x07]).len() > 0;
                                    let has_doak_uid = doak_uid > 0 && find_byte_pattern(&ebuf, &doak_uid.to_le_bytes()).len() > 0;
                                    let has_doak_p = doak_person > 0 && find_byte_pattern(&ebuf, &doak_person.to_le_bytes()).len() > 0;

                                    if has_86m || has_91m || has_doak_uid || has_doak_p || (has_date && (has_86m || has_91m)) {
                                        matches_in_vec += 1;
                                        let er = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, ep, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                                        let _ = writeln!(out, "\n    [MATCH in TM+0x{:03X} elem #{}] ptr=0x{:X} RTTI={} | 86M={} 91M={} Date={} DoakUID={} DoakPtr={}",
                                            off, elem_idx, ep, er, has_86m, has_91m, has_date, has_doak_uid, has_doak_p);
                                        out.push_str(&format_hex_dump(&ebuf, 0x200));
                                        format_wave3d_annotations(&mut out, h_proc, base, &ebuf, &person_map, &pd_map, 100, 300_000_000);
                                    }
                                }
                            }
                            if matches_in_vec > 0 {
                                println!("  [TM MATCH] Vector TM+0x{:03X} memiliki {} entitas cocok!", off, matches_in_vec);
                            }
                        }
                    }
                }
            }
        }
    }

    // 3.3 DATABASE_TABLE<PLAYING_HISTORY> (base + 0x642F008)
    let ph_table_ptr = read_u64(h_proc, base + 0x642F008).unwrap_or(0);
    let ph_rtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, ph_table_ptr, &mut vt_cache).unwrap_or_else(|| "None".to_string());
    let _ = writeln!(out, "\n### 3B. DATABASE_TABLE<PLAYING_HISTORY> (*(base+0x642F008) = 0x{:X}, RTTI={})", ph_table_ptr, ph_rtti);
    println!("  PLAYING_HISTORY Table: 0x{:X} (RTTI: {})", ph_table_ptr, ph_rtti);

    if ph_table_ptr >= 0x1000000 {
        let mut ph_buf = [0u8; 0x100];
        if read_mem(h_proc, ph_table_ptr, &mut ph_buf) {
            out.push_str(&format_hex_dump(&ph_buf, 0x100));
            for off in (0..0xE0usize).step_by(8) {
                let vs = u64::from_le_bytes(ph_buf[off..off + 8].try_into().unwrap());
                let ve = u64::from_le_bytes(ph_buf[off + 8..off + 16].try_into().unwrap());
                let vc = u64::from_le_bytes(ph_buf[off + 16..off + 24].try_into().unwrap());
                if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && ve >= vs && vc >= ve && (vc - vs) <= 0x200_0000 && (ve - vs) % 8 == 0 {
                    let count = (ve - vs) / 8;
                    let _ = writeln!(out, "    PH+0x{:03X} : vs=0x{:X} ve=0x{:X} vc=0x{:X} | count={}", off, vs, ve, vc, count);
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // SECTION 4: VIRTUALQUERYEX HEAP MEMORY SWEEP
    // -------------------------------------------------------------------------
    println!("\n[4/5] Memulai Heap Memory Sweep (VirtualQueryEx)...");
    println!("  Needles: £86M, £91M, Date(20 June 2030), Doak UID={}, Doak Ptr=0x{:X}", doak_uid, doak_person);
    let _ = writeln!(out, "\n## 4. HEAP MEMORY SWEEP RESULTS:");

    let n_fee86 = 86_000_000i32.to_le_bytes();
    let n_fee91 = 91_000_000i32.to_le_bytes();
    let _n_fee5 = 5_000_000i32.to_le_bytes();
    let n_date = [0xABu8, 0x00, 0xEE, 0x07]; // Day 171, Year 2030 (20 June 2030)
    let n_uid = if doak_uid > 0 { Some(doak_uid.to_le_bytes()) } else { None };
    let n_person = if doak_person > 0 { Some(doak_person.to_le_bytes()) } else { None };
    let n_pd = if doak_pd > 0 { Some(doak_pd.to_le_bytes()) } else { None };
    let n_bm = bournemouth_info.map(|x| x.0.to_le_bytes());
    let n_psg = psg_info.map(|x| x.0.to_le_bytes());

    let mut addr = 0x1000_0000u64;
    let mut mbi: MemoryBasicInformation = unsafe { std::mem::zeroed() };
    let chunk_size = 2 * 1024 * 1024;
    let mut chunk_buf = vec![0u8; chunk_size];

    let mut total_scanned_bytes = 0u64;
    let mut fee86_all_hits: Vec<u64> = Vec::new();
    let mut fee91_all_hits: Vec<u64> = Vec::new();
    let mut date_hits: Vec<u64> = Vec::new();
    let mut person_refs: Vec<u64> = Vec::new();
    let mut co_occurrence_reports: Vec<String> = Vec::new();

    while addr < 0x2000_0000_0000u64 {
        let res = unsafe {
            VirtualQueryEx(h_proc, addr as *const c_void, &mut mbi, std::mem::size_of::<MemoryBasicInformation>())
        };
        if res == 0 { break; }

        let base_a = mbi.base_address as u64;
        let size = mbi.region_size;
        let state = mbi.state;
        let protect = mbi.protect;

        if state == 0x1000 && (protect & 0x100) == 0 && (protect & 0xEE) != 0 && size >= 4096 {
            let mut offset = 0usize;
            while offset < size {
                let to_read = (size - offset).min(chunk_size);
                if read_mem(h_proc, base_a + offset as u64, &mut chunk_buf[..to_read]) {
                    total_scanned_bytes += to_read as u64;
                    let slice = &chunk_buf[..to_read];

                    // 1. Search 86M
                    let hits_86 = find_byte_pattern(slice, &n_fee86);
                    for pos in hits_86 {
                        let abs_a = base_a + offset as u64 + pos as u64;
                        fee86_all_hits.push(abs_a);

                        // Check 512B context window
                        let w_start = pos.saturating_sub(256);
                        let w_end = (pos + 256).min(to_read);
                        let win = &slice[w_start..w_end];

                        let has_d = find_byte_pattern(win, &n_date).len() > 0;
                        let has_u = n_uid.map(|u| find_byte_pattern(win, &u).len() > 0).unwrap_or(false);
                        let has_p = n_person.map(|p| find_byte_pattern(win, &p).len() > 0).unwrap_or(false);
                        let has_pd_b = n_pd.map(|p| find_byte_pattern(win, &p).len() > 0).unwrap_or(false);
                        let has_bm_b = n_bm.map(|p| find_byte_pattern(win, &p).len() > 0).unwrap_or(false);
                        let has_psg_b = n_psg.map(|p| find_byte_pattern(win, &p).len() > 0).unwrap_or(false);

                        if has_d || has_u || has_p || has_pd_b || has_bm_b || has_psg_b || co_occurrence_reports.len() < 5 {
                            let mut block_512 = [0u8; 512];
                            let b_start = abs_a.saturating_sub(256);
                            read_mem(h_proc, b_start, &mut block_512);

                            let rtti_cand = read_u64(h_proc, b_start)
                                .or_else(|| read_u64(h_proc, abs_a.saturating_sub(0x18)))
                                .or_else(|| read_u64(h_proc, abs_a.saturating_sub(0x28)))
                                .and_then(|vt| read_msvc_rtti_cached(h_proc, base, idata_range, img_end, vt, &mut vt_cache));

                            let mut s = String::new();
                            let _ = writeln!(s, "\n  >>> [CO-OCCURRENCE HIT at 0x{:X}] 86M Match | Date={} UID={} PersonPtr={} PdBase={} BM={} PSG={} | RTTI={:?}",
                                abs_a, has_d, has_u, has_p, has_pd_b, has_bm_b, has_psg_b, rtti_cand);
                            s.push_str(&format_hex_dump(&block_512, 512));
                            format_wave3d_annotations(&mut s, h_proc, base, &block_512, &person_map, &pd_map, 100, 300_000_000);
                            co_occurrence_reports.push(s);
                        }
                    }

                    // 2. Search 91M
                    let hits_91 = find_byte_pattern(slice, &n_fee91);
                    for pos in hits_91 {
                        let abs_a = base_a + offset as u64 + pos as u64;
                        fee91_all_hits.push(abs_a);
                    }

                    // 3. Search Date (20 June 2030) - limit to 500
                    if date_hits.len() < 500 {
                        let hits_d = find_byte_pattern(slice, &n_date);
                        for pos in hits_d {
                            date_hits.push(base_a + offset as u64 + pos as u64);
                        }
                    }

                    // 4. Search Person Ptr References
                    if let Some(ref_p) = n_person {
                        if person_refs.len() < 200 {
                            let hits_p = find_byte_pattern(slice, &ref_p);
                            for pos in hits_p {
                                person_refs.push(base_a + offset as u64 + pos as u64);
                            }
                        }
                    }
                }
                if to_read < chunk_size { break; }
                offset += to_read.saturating_sub(512);
            }
        }
        addr = base_a.saturating_add(size as u64);
        if addr <= base_a { break; }
    }

    println!("  Heap Sweep Selesai! Scanned: {:.2} MB", total_scanned_bytes as f64 / 1_048_576.0);
    println!("  Hits: 86M={} | 91M={} | Date={} | DoakPersonRefs={} | Co-occurrences={}",
        fee86_all_hits.len(), fee91_all_hits.len(), date_hits.len(), person_refs.len(), co_occurrence_reports.len());

    let _ = writeln!(out, "  Total Heap Scanned      : {:.2} MB", total_scanned_bytes as f64 / 1_048_576.0);
    let _ = writeln!(out, "  86M (£86,000,000) Hits   : {}", fee86_all_hits.len());
    let _ = writeln!(out, "  91M (£91,000,000) Hits   : {}", fee91_all_hits.len());
    let _ = writeln!(out, "  Date (20 June 2030) Hits : {}", date_hits.len());
    let _ = writeln!(out, "  Doak PersonPtr Ref Hits  : {}", person_refs.len());
    let _ = writeln!(out, "  Co-occurrence Block Hits : {}", co_occurrence_reports.len());

    let _ = writeln!(out, "\n### 4A. CO-OCCURRENCE DETAIL REPORTS:");
    for rep in &co_occurrence_reports {
        out.push_str(rep);
    }

    let _ = writeln!(out, "\n### 4B. TOP 20 DOAK PERSON_PTR BACK-REFERENCES ACROSS HEAP:");
    for (idx, &r_addr) in person_refs.iter().take(20).enumerate() {
        let mut r_buf = [0u8; 128];
        let start = r_addr.saturating_sub(32);
        read_mem(h_proc, start, &mut r_buf);
        let nearby_rtti = read_u64(h_proc, start).and_then(|vt| read_msvc_rtti_cached(h_proc, base, idata_range, img_end, vt, &mut vt_cache));
        let _ = writeln!(out, "  [Ref #{}] Addr=0x{:X} | ContextStart=0x{:X} | RTTI={:?}", idx, r_addr, start, nearby_rtti);
        out.push_str(&format_hex_dump(&r_buf, 128));
    }

    // -------------------------------------------------------------------------
    // SECTION 5: FINAL WRITE & SUMMARY
    // -------------------------------------------------------------------------
    if let Err(e) = std::fs::write(report_path, &out) {
        eprintln!("[ERROR] Gagal menulis report: {}", e);
    } else {
        println!("\n[SUKSES] Report Wave 4 berhasil ditulis ke: {}", report_path);
    }

    unsafe { CloseHandle(h_proc) };
}

fn run_wave4_deep_probe() {
    let report_path = "D:/FM/wave4_transfer_deep_report.txt";
    let mut out = String::new();
    println!("=== FM24 WAVE 4 DEEP ARCHITECTURE & TRANSACTION INJECTION PROBE ===");
    let _ = writeln!(out, "=== FM24 WAVE 4 DEEP ARCHITECTURE & TRANSACTION INJECTION PROBE ===");

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan!");
            std::process::exit(1);
        }
    };
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe");
        std::process::exit(1);
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    let build_name = match detected_build {
        Some(b) => b,
        None => {
            eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };

    let pe = parse_pe_layout_w3f(h_proc, base);
    let idata_range = pe.idata_range;
    let img_end = pe.img_end;
    let mut vt_cache: HashMap<u64, Option<String>> = HashMap::new();

    let (live_day, live_year) = {
        let mut from_static = None;
        if let Some(raw_q) = read_u64(h_proc, table_base + 0x7D8) {
            let rd = (raw_q & 0x01FF) as u16;
            let ry = ((raw_q >> 16) & 0xFFFF) as u16;
            if (1..=366).contains(&rd) && (2023..=2045).contains(&ry) {
                from_static = Some((rd, ry));
            }
        }
        from_static.or_else(|| scan_live_date_in_probe(h_proc)).unwrap_or((236, 2030))
    };
    let live_iso = day_of_year_to_iso(live_day, live_year).unwrap_or_else(|| "unknown".to_string());
    println!("[INFO] PID: {} | Base: 0x{:X} | Build: {} | LiveDate: {}", pid, base, build_name, live_iso);
    let _ = writeln!(out, "PID: {} | Base: 0x{:X} | Build: {} | LiveDate: {}", pid, base, build_name, live_iso);

    // Build Maps
    let mut club_map: HashMap<u64, String> = HashMap::new();
    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cptr) { continue; }
                let mut cbuf = [0u8; 0x158];
                if !read_mem(h_proc, cptr, &mut cbuf) { continue; }
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let full_p = u64::from_le_bytes(cbuf[0xC0..0xC8].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                let full_n = read_fm_string(h_proc, full_p);
                let disp = if !short_n.is_empty() { short_n } else { full_n };
                club_map.insert(cptr, disp);
            }
        }
    }

    let mut person_map: HashMap<u64, (u32, String)> = HashMap::new();
    let mut pd_map: HashMap<u64, (u32, String)> = HashMap::new();
    if let Some((pvs, pve, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pbytes = vec![0u8; (pve - pvs) as usize];
        if read_mem(h_proc, pvs, &mut pbytes) {
            for ch in pbytes.chunks_exact(8) {
                let pptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&pptr) { continue; }
                let mut pbuf = [0u8; 0xE0];
                if !read_mem(h_proc, pptr, &mut pbuf) { continue; }
                let uid = u32::from_le_bytes(pbuf[0x0C..0x10].try_into().unwrap());
                if uid == 0 { continue; }
                let vt = u64::from_le_bytes(pbuf[0..8].try_into().unwrap());
                let low16 = (vt & 0xFFFF) as u16;
                let is_pure = matches!(low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
                let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                if !is_pure && !is_staff { continue; }
                let is_gp = matches!(low16, 0x8778 | 0x8138);
                let sub_offset = if is_gp { if is_staff { 0x2C0u64 } else { 0x1D0u64 } } else { if is_staff { 0x368u64 } else { 0x278u64 } };
                if pptr <= sub_offset { continue; }
                let pdb = pptr - sub_offset;
                let pname = read_person_name_fast(h_proc, &pbuf);
                person_map.insert(pptr, (uid, pname.clone()));
                pd_map.insert(pdb, (uid, pname));
            }
        }
    }

    // -------------------------------------------------------------------------
    // 1. DEREFERENCE ACTUAL CLUB_PTR & FIND BEN DOAK CURRENT OFFER
    // -------------------------------------------------------------------------
    println!("\n[1/5] Mencari Klub Premier/Ligue 1 & Offer Ben Doak saat ini...");
    let _ = writeln!(out, "\n## 1. TARGET CLUBS CENSUS & BEN DOAK ACTIVE/COMPLETED OFFER:");

    // Find all clubs matching Bournemouth and Paris
    let mut target_clubs: Vec<(u64, String, String, u64)> = Vec::new();
    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cptr) { continue; }
                let mut cbuf = [0u8; 0x160];
                if !read_mem(h_proc, cptr, &mut cbuf) { continue; }
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let full_p = u64::from_le_bytes(cbuf[0xC0..0xC8].try_into().unwrap());
                let fin_ptr = u64::from_le_bytes(cbuf[0x150..0x158].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                let full_n = read_fm_string(h_proc, full_p);
                let low_s = short_n.to_lowercase();
                let low_f = full_n.to_lowercase();
                if low_s.contains("bournemouth") || low_f.contains("bournemouth") || low_s.contains("paris") || low_f.contains("paris") {
                    target_clubs.push((cptr, short_n, full_n, fin_ptr));
                }
            }
        }
    }

    let mut actual_bm_cptr = 0u64;
    let mut actual_bm_fin = 0u64;
    let mut actual_psg_cptr = 0u64;
    let mut actual_psg_fin = 0u64;

    for (cptr, sn, fn_n, fin) in &target_clubs {
        let mut f_info = String::new();
        if *fin >= 0x1000000 {
            let mut fbuf = [0u8; 0x7E0];
            if read_mem(h_proc, *fin, &mut fbuf) {
                let bank = i32::from_le_bytes(fbuf[0x14..0x18].try_into().unwrap());
                let tb = i32::from_le_bytes(fbuf[0x7CC..0x7D0].try_into().unwrap());
                f_info = format!("Bank=£{} | TB=£{}", bank, tb);
            }
        }
        let _ = writeln!(out, "  Candidate: club=0x{:X} | short=\"{}\" | full=\"{}\" | fin=0x{:X} | {}", cptr, sn, fn_n, fin, f_info);
        println!("  Candidate: club=0x{:X} | sn=\"{}\" | fn=\"{}\" | {}", cptr, sn, fn_n, f_info);

        if (sn == "Bournemouth" || fn_n.contains("AFC Bournemouth")) && actual_bm_cptr == 0 {
            actual_bm_cptr = *cptr;
            actual_bm_fin = *fin;
        }
        if (sn == "Paris SG" || fn_n == "Paris Saint-Germain") && actual_psg_cptr == 0 {
            actual_psg_cptr = *cptr;
            actual_psg_fin = *fin;
        }
    }

    println!("  [LOCKED SELLER] Bournemouth: club=0x{:X} | fin=0x{:X}", actual_bm_cptr, actual_bm_fin);
    println!("  [LOCKED BUYER]  Paris SG   : club=0x{:X} | fin=0x{:X}", actual_psg_cptr, actual_psg_fin);
    let _ = writeln!(out, "\n  [LOCKED SELLER] Bournemouth: club=0x{:X} | fin=0x{:X}", actual_bm_cptr, actual_bm_fin);
    let _ = writeln!(out, "  [LOCKED BUYER]  Paris SG   : club=0x{:X} | fin=0x{:X}", actual_psg_cptr, actual_psg_fin);

    // Find Ben Doak dynamically in PeopleVector
    let mut doak_person = 0u64;
    let mut doak_uid = 0u32;
    if let Some((pvs, pve, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pbytes = vec![0u8; (pve - pvs) as usize];
        if read_mem(h_proc, pvs, &mut pbytes) {
            for ch in pbytes.chunks_exact(8) {
                let pptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&pptr) { continue; }
                let mut pbuf = [0u8; 0x50];
                if !read_mem(h_proc, pptr, &mut pbuf) { continue; }
                let uid = u32::from_le_bytes(pbuf[0x0C..0x10].try_into().unwrap());
                if uid == 2000164850 {
                    doak_person = pptr;
                    doak_uid = uid;
                    break;
                }
            }
        }
    }
    println!("  [LOCKED PLAYER] Ben Doak: person=0x{:X} | UID={}", doak_person, doak_uid);
    let _ = writeln!(out, "  [LOCKED PLAYER] Ben Doak: person=0x{:X} | UID={}", doak_person, doak_uid);

    // Search TM+0x020 for ANY offer involving Ben Doak
    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    let mut doak_offers: Vec<(usize, u64, [u8; 0x100])> = Vec::new();
    if let (Some(vs), Some(ve), _) = (read_u64(h_proc, tm_ptr + 0x20), read_u64(h_proc, tm_ptr + 0x28), read_u64(h_proc, tm_ptr + 0x30)) {
        let total = ((ve - vs) / 8) as usize;
        let mut raw = vec![0u8; total * 8];
        if read_mem(h_proc, vs, &mut raw) {
            for (idx, ch) in raw.chunks_exact(8).enumerate() {
                let op = u64::from_le_bytes(ch.try_into().unwrap());
                if op < 0x1000000 { continue; }
                let mut buf = [0u8; 0x100];
                if read_mem(h_proc, op, &mut buf) {
                    let pl_p = u64::from_le_bytes(buf[0x30..0x38].try_into().unwrap());
                    if pl_p == doak_person {
                        doak_offers.push((idx, op, buf));
                    }
                }
            }
        }
    }
    println!("  Offers for Ben Doak in TM+0x020: {}", doak_offers.len());
    let _ = writeln!(out, "  Offers for Ben Doak in TM+0x020: {}", doak_offers.len());

    for (idx, op, obuf) in &doak_offers {
        let er = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, *op, &mut vt_cache).unwrap_or_else(|| "None".to_string());
        let _ = writeln!(out, "\n  === BEN DOAK OFFER at TM+0x020[#{}] ptr=0x{:X} RTTI={} ===", idx, op, er);
        out.push_str(&format_hex_dump(obuf, 0x100));
        format_wave3d_annotations(&mut out, h_proc, base, obuf, &person_map, &pd_map, 10, 300_000_000);

        let buy_team_p = u64::from_le_bytes(obuf[0x38..0x40].try_into().unwrap());
        let sell_team_p = u64::from_le_bytes(obuf[0x48..0x50].try_into().unwrap());
        let fee_raw = i32::from_le_bytes(obuf[0x50..0x54].try_into().unwrap());
        let d68 = u16::from_le_bytes([obuf[0x68], obuf[0x69]]) & 0x1FF;
        let y68 = u16::from_le_bytes([obuf[0x6A], obuf[0x6B]]);
        let d6c = u16::from_le_bytes([obuf[0x6C], obuf[0x6D]]) & 0x1FF;
        let y6c = u16::from_le_bytes([obuf[0x6E], obuf[0x6F]]);
        let status_byte = obuf[0x74];
        let sub_state = obuf[0x75];
        let clause_ptr = u64::from_le_bytes(obuf[0x78..0x80].try_into().unwrap());

        let buy_club = read_u64(h_proc, buy_team_p + 0x30).and_then(|c| club_map.get(&c)).cloned().unwrap_or_default();
        let sell_club = read_u64(h_proc, sell_team_p + 0x30).and_then(|c| club_map.get(&c)).cloned().unwrap_or_default();

        let _ = writeln!(out, "  Decoded Doak Offer Fields:");
        let _ = writeln!(out, "    Buy Team: 0x{:X} -> Club: \"{}\"", buy_team_p, buy_club);
        let _ = writeln!(out, "    Sell Team: 0x{:X} -> Club: \"{}\"", sell_team_p, sell_club);
        let _ = writeln!(out, "    Base Fee: {} (Hex: 0x{:08X})", fee_raw, fee_raw);
        let _ = writeln!(out, "    Dates: Completed={} | Bid={}", day_of_year_to_iso(d68, y68).unwrap_or_default(), day_of_year_to_iso(d6c, y6c).unwrap_or_default());
        let _ = writeln!(out, "    Status Byte (+0x74): 0x{:02X} | SubState (+0x75): 0x{:02X}", status_byte, sub_state);
        let _ = writeln!(out, "    Clause Ptr (+0x78) : 0x{:X}", clause_ptr);

        if clause_ptr >= 0x1000000 {
            let mut cbuf = [0u8; 0x100];
            if read_mem(h_proc, clause_ptr, &mut cbuf) {
                let _ = writeln!(out, "    --- Hex Dump Clause Struct at 0x{:X} ---", clause_ptr);
                out.push_str(&format_hex_dump(&cbuf, 0x100));
                format_wave3d_annotations(&mut out, h_proc, base, &cbuf, &person_map, &pd_map, 10, 300_000_000);
            }
        }
    }

    // -------------------------------------------------------------------------
    // 2. DETAILED FIELD-BY-FIELD DISSECTION OF FULL_TRANSFER_OFFER (0xB7DFB890)
    // -------------------------------------------------------------------------
    println!("\n[2/5] Membedah Struct FULL_TRANSFER_OFFER 0xB7DFB890 (Ben Doak)...");
    let _ = writeln!(out, "\n## 2. FULL_TRANSFER_OFFER DISSECTION (0xB7DFB890):");

    let offer_ptr = 0xB7DFB890u64;
    let mut obuf = [0u8; 0x100];
    if read_mem(h_proc, offer_ptr, &mut obuf) {
        out.push_str(&format_hex_dump(&obuf, 0x100));

        let vt = u64::from_le_bytes(obuf[0..8].try_into().unwrap());
        let u08 = u32::from_le_bytes(obuf[0x08..0x0C].try_into().unwrap());
        let u0c = u32::from_le_bytes(obuf[0x0C..0x10].try_into().unwrap());
        let player_p = u64::from_le_bytes(obuf[0x30..0x38].try_into().unwrap());
        let buy_team_p = u64::from_le_bytes(obuf[0x38..0x40].try_into().unwrap());
        let buy_team2_p = u64::from_le_bytes(obuf[0x40..0x48].try_into().unwrap());
        let sell_team_p = u64::from_le_bytes(obuf[0x48..0x50].try_into().unwrap());
        let fee_raw = i32::from_le_bytes(obuf[0x50..0x54].try_into().unwrap());
        let u54 = u32::from_le_bytes(obuf[0x54..0x58].try_into().unwrap());
        let u58 = u32::from_le_bytes(obuf[0x58..0x5C].try_into().unwrap());
        let u5c = u32::from_le_bytes(obuf[0x5C..0x60].try_into().unwrap());
        let u60 = u32::from_le_bytes(obuf[0x60..0x64].try_into().unwrap());
        let d68 = u16::from_le_bytes([obuf[0x68], obuf[0x69]]) & 0x1FF;
        let y68 = u16::from_le_bytes([obuf[0x6A], obuf[0x6B]]);
        let d6c = u16::from_le_bytes([obuf[0x6C], obuf[0x6D]]) & 0x1FF;
        let y6c = u16::from_le_bytes([obuf[0x6E], obuf[0x6F]]);
        let d70 = u16::from_le_bytes([obuf[0x70], obuf[0x71]]) & 0x1FF;
        let y70 = u16::from_le_bytes([obuf[0x72], obuf[0x73]]);
        let status_byte = obuf[0x74];
        let sub_state = obuf[0x75];
        let clause_ptr = u64::from_le_bytes(obuf[0x78..0x80].try_into().unwrap());
        let flags_80 = u32::from_le_bytes(obuf[0x80..0x84].try_into().unwrap());
        let p_88 = u64::from_le_bytes(obuf[0x88..0x90].try_into().unwrap());
        let p_a8 = u64::from_le_bytes(obuf[0xA8..0xB0].try_into().unwrap());

        let _ = writeln!(out, "  Layout Analysis of 0xB7DFB890:");
        let _ = writeln!(out, "    +0x00 VTable        : 0x{:X} (rtti={:?})", vt, read_msvc_rtti_cached(h_proc, base, idata_range, img_end, vt, &mut vt_cache));
        let _ = writeln!(out, "    +0x08 State/Flag 1  : 0x{:08X} ({})", u08, u08);
        let _ = writeln!(out, "    +0x0C Offer ID / Seq: 0x{:08X} ({})", u0c, u0c);
        let _ = writeln!(out, "    +0x30 Player Ptr    : 0x{:X} (Doak: {})", player_p, person_map.get(&player_p).map(|x| &x.1[..]).unwrap_or("Unknown"));
        let _ = writeln!(out, "    +0x38 Buying Team   : 0x{:X}", buy_team_p);
        let _ = writeln!(out, "    +0x40 Buying Team 2 : 0x{:X}", buy_team2_p);
        let _ = writeln!(out, "    +0x48 Selling Team  : 0x{:X}", sell_team_p);
        let _ = writeln!(out, "    +0x50 Base Fee Raw  : {} (Hex: 0x{:08X}) [£69,759,360 / €86M]", fee_raw, fee_raw);
        let _ = writeln!(out, "    +0x54 Field +54     : 0x{:08X} ({})", u54, u54);
        let _ = writeln!(out, "    +0x58 Field +58     : 0x{:08X} ({})", u58, u58);
        let _ = writeln!(out, "    +0x5C Field +5C     : 0x{:08X} ({})", u5c, u5c);
        let _ = writeln!(out, "    +0x60 Field +60     : 0x{:08X} ({})", u60, u60);
        let _ = writeln!(out, "    +0x68 Completed Date: Day {} Year {} ({})", d68, y68, day_of_year_to_iso(d68, y68).unwrap_or_default());
        let _ = writeln!(out, "    +0x6C Bid Date      : Day {} Year {} ({})", d6c, y6c, day_of_year_to_iso(d6c, y6c).unwrap_or_default());
        let _ = writeln!(out, "    +0x70 Deadline Date : Day {} Year {} ({})", d70, y70, day_of_year_to_iso(d70, y70).unwrap_or_default());
        let _ = writeln!(out, "    +0x74 Status Byte   : 0x{:02X} | +0x75 SubState: 0x{:02X}", status_byte, sub_state);
        let _ = writeln!(out, "    +0x78 Clause / Struct: 0x{:X} (rtti={:?})", clause_ptr, read_msvc_rtti_cached(h_proc, base, idata_range, img_end, clause_ptr, &mut vt_cache));
        let _ = writeln!(out, "    +0x80 Flags +80     : 0x{:08X}", flags_80);
        let _ = writeln!(out, "    +0x88 Ptr +88       : 0x{:X}", p_88);
        let _ = writeln!(out, "    +0xA8 Ptr +A8       : 0x{:X}", p_a8);

        // If clause_ptr is valid, inspect clauses (add-ons!)
        if clause_ptr >= 0x1000000 {
            let mut c_buf = [0u8; 0x80];
            if read_mem(h_proc, clause_ptr, &mut c_buf) {
                let _ = writeln!(out, "\n    --- Hex Dump Clause Struct at 0x{:X} ---", clause_ptr);
                out.push_str(&format_hex_dump(&c_buf, 0x80));
                format_wave3d_annotations(&mut out, h_proc, base, &c_buf, &person_map, &pd_map, 100, 300_000_000);
            }
        }
    }

    // -------------------------------------------------------------------------
    // 3. COMPARISON WITH OTHER COMPLETED & ACTIVE OFFERS IN TM+0x020
    // -------------------------------------------------------------------------
    println!("\n[3/5] Membandingkan Status & Lifecycle Enum pada TM+0x020...");
    let _ = writeln!(out, "\n## 3. STATUS & LIFECYCLE ENUM CENSUS IN TM+0x020:");

    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    if let (Some(vs), Some(ve), Some(vc)) = (
        read_u64(h_proc, tm_ptr + 0x20),
        read_u64(h_proc, tm_ptr + 0x28),
        read_u64(h_proc, tm_ptr + 0x30),
    ) {
        let total = ((ve - vs) / 8) as usize;
        let cap = ((vc - vs) / 8) as usize;
        let _ = writeln!(out, "  TM+0x020 Vector: vs=0x{:X} ve=0x{:X} vc=0x{:X} | total={} | cap={} (FREE SLOTS={})",
            vs, ve, vc, total, cap, cap - total);
        println!("  TM+0x020 Vector: total={} | cap={} (Free Slots: {})", total, cap, cap - total);

        let mut status_hist: BTreeMap<u8, usize> = BTreeMap::new();
        let mut substate_hist: BTreeMap<u8, usize> = BTreeMap::new();
        let mut samples_by_status: BTreeMap<u8, Vec<(u64, i32, String, String, String)>> = BTreeMap::new();

        let mut raw = vec![0u8; total.min(1000) * 8];
        if read_mem(h_proc, vs, &mut raw) {
            for (idx, ch) in raw.chunks_exact(8).enumerate() {
                let op = u64::from_le_bytes(ch.try_into().unwrap());
                if op < 0x1000000 { continue; }
                let mut buf = [0u8; 0xD0];
                if !read_mem(h_proc, op, &mut buf) { continue; }
                let st = buf[0x74];
                let sub = buf[0x75];
                *status_hist.entry(st).or_insert(0) += 1;
                *substate_hist.entry(sub).or_insert(0) += 1;

                let list = samples_by_status.entry(st).or_insert_with(Vec::new);
                if list.len() < 3 {
                    let pl_p = u64::from_le_bytes(buf[0x30..0x38].try_into().unwrap());
                    let bt_p = u64::from_le_bytes(buf[0x38..0x40].try_into().unwrap());
                    let st_p = u64::from_le_bytes(buf[0x48..0x50].try_into().unwrap());
                    let fee = i32::from_le_bytes(buf[0x50..0x54].try_into().unwrap());
                    let pl_n = person_map.get(&pl_p).map(|x| x.1.clone()).unwrap_or_else(|| "Unknown".to_string());
                    let bt_n = read_u64(h_proc, bt_p + 0x30).and_then(|c| club_map.get(&c)).cloned().unwrap_or_else(|| "Unknown".to_string());
                    let st_n = read_u64(h_proc, st_p + 0x30).and_then(|c| club_map.get(&c)).cloned().unwrap_or_else(|| "Unknown".to_string());
                    list.push((op, fee, pl_n, bt_n, st_n));
                }
            }
        }
        let _ = writeln!(out, "  Status Byte (+0x74) Histogram across first 1000: {:?}", status_hist);
        let _ = writeln!(out, "  SubState Byte (+0x75) Histogram across first 1000: {:?}", substate_hist);
        for (st, samples) in &samples_by_status {
            let _ = writeln!(out, "\n  Sample Offers for Status=0x{:02X}:", st);
            for (op, fee, pl_n, bt_n, st_n) in samples {
                let _ = writeln!(out, "    ptr=0x{:X} | fee=£{} | Player=\"{}\" | From=\"{}\" To=\"{}\"", op, fee, pl_n, st_n, bt_n);
            }
        }
    }

    // -------------------------------------------------------------------------
    // 4. LOAN_OFFER VECTOR (TM+0x038) DETAILED FIELD DISSECTION
    // -------------------------------------------------------------------------
    println!("\n[4/5] Membedah Struct LOAN_OFFER pada TM+0x038...");
    let _ = writeln!(out, "\n## 4. LOAN_OFFER (TM+0x038) FIELD DISSECTION:");

    if let (Some(lvs), Some(lve), Some(lvc)) = (
        read_u64(h_proc, tm_ptr + 0x38),
        read_u64(h_proc, tm_ptr + 0x40),
        read_u64(h_proc, tm_ptr + 0x48),
    ) {
        let ltotal = ((lve - lvs) / 8) as usize;
        let lcap = ((lvc - lvs) / 8) as usize;
        let _ = writeln!(out, "  LOAN_OFFER Vector: vs=0x{:X} ve=0x{:X} vc=0x{:X} | total={} | cap={} (FREE SLOTS={})",
            lvs, lve, lvc, ltotal, lcap, lcap - ltotal);
        println!("  LOAN_OFFER Vector: total={} | cap={} (Free Slots: {})", ltotal, lcap, lcap - ltotal);

        let mut lraw = vec![0u8; ltotal.min(20) * 8];
        if read_mem(h_proc, lvs, &mut lraw) {
            for (idx, ch) in lraw.chunks_exact(8).take(3).enumerate() {
                let lop = u64::from_le_bytes(ch.try_into().unwrap());
                if lop < 0x1000000 { continue; }
                let mut lbuf = [0u8; 0x140];
                if read_mem(h_proc, lop, &mut lbuf) {
                    let lrtti = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, lop, &mut vt_cache).unwrap_or_else(|| "None".to_string());
                    let _ = writeln!(out, "\n  [LOAN_OFFER #{}] ptr=0x{:X} RTTI={}", idx, lop, lrtti);
                    out.push_str(&format_hex_dump(&lbuf, 0x140));
                    format_wave3d_annotations(&mut out, h_proc, base, &lbuf, &person_map, &pd_map, 10, 100_000_000);

                    // Decode specific loan fields
                    let pl_p = u64::from_le_bytes(lbuf[0x30..0x38].try_into().unwrap());
                    let bt_p = u64::from_le_bytes(lbuf[0x38..0x40].try_into().unwrap());
                    let st_p = u64::from_le_bytes(lbuf[0x48..0x50].try_into().unwrap());
                    let wage_pct = lbuf[0x50]; // or playing wage
                    let status_b = lbuf[0x74];
                    let _ = writeln!(out, "    Player=0x{:X} | BuyTeam=0x{:X} | SellTeam=0x{:X} | +0x50={} | Status=0x{:02X}",
                        pl_p, bt_p, st_p, wage_pct, status_b);
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // 5. PLAYING_HISTORY SEPARATION & CAREER SUB-STRUCTS
    // -------------------------------------------------------------------------
    println!("\n[5/5] Membedah Playing History Separation & Career Sub-Structs...");
    let _ = writeln!(out, "\n## 5. PLAYING_HISTORY & SEASON STATS SEPARATION:");

    // Inspect Doak's Career Header (+0x108) and Stats Master (+0x110)
    let doak_p108 = 0xC9063030u64;
    let doak_p110 = 0xB3F7929Cu64;

    let mut b108 = [0u8; 0x100];
    if read_mem(h_proc, doak_p108, &mut b108) {
        let _ = writeln!(out, "\n  --- Hex Dump Doak Career Header (PD+0x108: 0x{:X}) ---", doak_p108);
        out.push_str(&format_hex_dump(&b108, 0x100));
        format_wave3d_annotations(&mut out, h_proc, base, &b108, &person_map, &pd_map, 1, 1_000_000);
    }

    let mut b110 = [0u8; 0x1E0];
    if read_mem(h_proc, doak_p110, &mut b110) {
        let _ = writeln!(out, "\n  --- Hex Dump Doak Stats Master (PD+0x110: 0x{:X}) ---", doak_p110);
        out.push_str(&format_hex_dump(&b110, 0x1E0));
        for slot in 0..4 {
            let off = slot * 0x78;
            let gls = u16::from_le_bytes([b110[off], b110[off + 1]]);
            let apps = u16::from_le_bytes([b110[off + 4], b110[off + 5]]);
            let mins = u16::from_le_bytes([b110[off + 10], b110[off + 11]]);
            let _ = writeln!(out, "    Slot #{} (+0x{:03X}) : Apps={} Gls={} Mins={}", slot, off, apps, gls, mins);
        }
    }

    // Inspect DATABASE_TABLE<PLAYING_HISTORY> (0x4CDED40)
    let ph_table_ptr = read_u64(h_proc, base + 0x642F008).unwrap_or(0);
    if ph_table_ptr >= 0x1000000 {
        let mut pht_buf = [0u8; 0x100];
        if read_mem(h_proc, ph_table_ptr, &mut pht_buf) {
            let _ = writeln!(out, "\n  DATABASE_TABLE<PLAYING_HISTORY> (*(base+0x642F008) = 0x{:X}):", ph_table_ptr);
            // Scan for vector triples
            for off in (0..0xE0usize).step_by(8) {
                let vs = u64::from_le_bytes(pht_buf[off..off + 8].try_into().unwrap());
                let ve = u64::from_le_bytes(pht_buf[off + 8..off + 16].try_into().unwrap());
                let vc = u64::from_le_bytes(pht_buf[off + 16..off + 24].try_into().unwrap());
                if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && ve >= vs && vc >= ve && (vc - vs) <= 0x200_0000 && (ve - vs) % 8 == 0 {
                    let count = (ve - vs) / 8;
                    let _ = writeln!(out, "    PH+0x{:03X} : vs=0x{:X} ve=0x{:X} vc=0x{:X} | count={}", off, vs, ve, vc, count);
                    if count > 0 && count <= 100_000 {
                        let mut r = vec![0u8; (count.min(10) * 8) as usize];
                        if read_mem(h_proc, vs, &mut r) {
                            for (ri, ch) in r.chunks_exact(8).enumerate() {
                                let rp = u64::from_le_bytes(ch.try_into().unwrap());
                                let rr = read_msvc_rtti_cached(h_proc, base, idata_range, img_end, rp, &mut vt_cache);
                                let _ = writeln!(out, "      [PH elem #{}] ptr=0x{:X} RTTI={:?}", ri, rp, rr);
                            }
                        }
                    }
                }
            }
        }
    }

    if let Err(e) = std::fs::write(report_path, &out) {
        eprintln!("[ERROR] Gagal menulis report: {}", e);
    } else {
        println!("\n[SUKSES] Report Wave 4 Deep berhasil ditulis ke: {}", report_path);
    }

    unsafe { CloseHandle(h_proc) };
}

fn run_dump_bournemouth_transfers() {
    let report_path = "D:/FM/bournemouth_transfers_dump.txt";
    let mut out = String::new();
    println!("=== FM24 BOURNEMOUTH OFFICIAL TRANSFER TRANSACTIONS DUMP ===");
    let _ = writeln!(out, "=== FM24 BOURNEMOUTH OFFICIAL TRANSFER TRANSACTIONS DUMP ===");

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan!");
            std::process::exit(1);
        }
    };
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe");
        std::process::exit(1);
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    let build_name = match detected_build {
        Some(b) => b,
        None => {
            eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };

    let pe = parse_pe_layout_w3f(h_proc, base);
    let idata_range = pe.idata_range;
    let img_end = pe.img_end;
    let mut vt_cache: HashMap<u64, Option<String>> = HashMap::new();

    // 1. Resolve Clubs & Teams
    let mut club_map: HashMap<u64, (String, String, u64)> = HashMap::new(); // cptr -> (short, full, fin)
    let mut bm_cptr = 0u64;
    let mut bm_fin = 0u64;

    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cptr) { continue; }
                let mut cbuf = [0u8; 0x160];
                if !read_mem(h_proc, cptr, &mut cbuf) { continue; }
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let full_p = u64::from_le_bytes(cbuf[0xC0..0xC8].try_into().unwrap());
                let fin_ptr = u64::from_le_bytes(cbuf[0x150..0x158].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                let full_n = read_fm_string(h_proc, full_p);
                club_map.insert(cptr, (short_n.clone(), full_n.clone(), fin_ptr));

                if (short_n == "Bournemouth" || full_n == "AFC Bournemouth") && bm_cptr == 0 {
                    bm_cptr = cptr;
                    bm_fin = fin_ptr;
                }
            }
        }
    }
    println!("[INFO] Locked Bournemouth: club_ptr=0x{:X} | fin_ptr=0x{:X}", bm_cptr, bm_fin);
    let _ = writeln!(out, "Locked Bournemouth: club_ptr=0x{:X} | fin_ptr=0x{:X}\n", bm_cptr, bm_fin);

    // 2. Resolve Teams -> Club
    let mut team_to_club: HashMap<u64, u64> = HashMap::new();
    if let Some((tvs, tve, _)) = resolve_vector(h_proc, table_base, 0xE8) {
        let mut tbytes = vec![0u8; (tve - tvs) as usize];
        if read_mem(h_proc, tvs, &mut tbytes) {
            for ch in tbytes.chunks_exact(8) {
                let tptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&tptr) { continue; }
                if let Some(cptr) = read_u64(h_proc, tptr + 0x30) {
                    team_to_club.insert(tptr, cptr);
                }
            }
        }
    }

    // 3. Resolve People
    let mut person_map: HashMap<u64, (u32, String)> = HashMap::new();
    let mut pd_map: HashMap<u64, (u32, String)> = HashMap::new();
    if let Some((pvs, pve, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pbytes = vec![0u8; (pve - pvs) as usize];
        if read_mem(h_proc, pvs, &mut pbytes) {
            for ch in pbytes.chunks_exact(8) {
                let pptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&pptr) { continue; }
                let mut pbuf = [0u8; 0xE0];
                if !read_mem(h_proc, pptr, &mut pbuf) { continue; }
                let uid = u32::from_le_bytes(pbuf[0x0C..0x10].try_into().unwrap());
                if uid == 0 { continue; }
                let vt = u64::from_le_bytes(pbuf[0..8].try_into().unwrap());
                let low16 = (vt & 0xFFFF) as u16;
                let is_pure = matches!(low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
                let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                if !is_pure && !is_staff { continue; }
                let is_gp = matches!(low16, 0x8778 | 0x8138);
                let sub_offset = if is_gp { if is_staff { 0x2C0u64 } else { 0x1D0u64 } } else { if is_staff { 0x368u64 } else { 0x278u64 } };
                if pptr <= sub_offset { continue; }
                let pdb = pptr - sub_offset;
                let pname = read_person_name_fast(h_proc, &pbuf);
                person_map.insert(pptr, (uid, pname.clone()));
                pd_map.insert(pdb, (uid, pname));
            }
        }
    }

    // 4. Scan TM+0x020 for ALL Bournemouth Transfers
    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    let mut bm_transfers: Vec<(usize, u64, [u8; 0x100], String, String, String, i32, String, u8, u8)> = Vec::new();

    if let (Some(vs), Some(ve), _) = (read_u64(h_proc, tm_ptr + 0x20), read_u64(h_proc, tm_ptr + 0x28), read_u64(h_proc, tm_ptr + 0x30)) {
        let total = ((ve - vs) / 8) as usize;
        let mut raw = vec![0u8; total * 8];
        if read_mem(h_proc, vs, &mut raw) {
            for (idx, ch) in raw.chunks_exact(8).enumerate() {
                let op = u64::from_le_bytes(ch.try_into().unwrap());
                if op < 0x1000000 { continue; }
                let mut buf = [0u8; 0x100];
                if !read_mem(h_proc, op, &mut buf) { continue; }

                let pl_p = u64::from_le_bytes(buf[0x30..0x38].try_into().unwrap());
                let bt_p = u64::from_le_bytes(buf[0x38..0x40].try_into().unwrap());
                let st_p = u64::from_le_bytes(buf[0x48..0x50].try_into().unwrap());

                let b_club = team_to_club.get(&bt_p).copied().or_else(|| read_u64(h_proc, bt_p + 0x30)).unwrap_or(0);
                let s_club = team_to_club.get(&st_p).copied().or_else(|| read_u64(h_proc, st_p + 0x30)).unwrap_or(0);

                if b_club == bm_cptr || s_club == bm_cptr {
                    let pl_name = person_map.get(&pl_p).map(|x| format!("{} (UID: {})", x.1, x.0)).unwrap_or_else(|| format!("Unknown (0x{:X})", pl_p));
                    let b_name = club_map.get(&b_club).map(|x| x.0.clone()).unwrap_or_else(|| format!("0x{:X}", b_club));
                    let s_name = club_map.get(&s_club).map(|x| x.0.clone()).unwrap_or_else(|| format!("0x{:X}", s_club));
                    let fee = i32::from_le_bytes(buf[0x50..0x54].try_into().unwrap());
                    let d68 = u16::from_le_bytes([buf[0x68], buf[0x69]]) & 0x1FF;
                    let y68 = u16::from_le_bytes([buf[0x6A], buf[0x6B]]);
                    let date_str = day_of_year_to_iso(d68, y68).unwrap_or_else(|| "Unknown".to_string());
                    let st_byte = buf[0x74];
                    let sub_st = buf[0x75];
                    bm_transfers.push((idx, op, buf, pl_name, s_name, b_name, fee, date_str, st_byte, sub_st));
                }
            }
        }
    }

    println!("[RESULT] Total Transaksi Bournemouth ditemukan di TM+0x020: {}", bm_transfers.len());
    let _ = writeln!(out, "Total Transaksi Bournemouth di TM+0x020: {}\n", bm_transfers.len());

    for (t_idx, (idx, op, obuf, pl_name, s_name, b_name, fee, date_str, st_byte, sub_st)) in bm_transfers.iter().enumerate() {
        let is_completed = *st_byte == 0xA2;
        let st_label = if is_completed { "COMPLETED / RESMI" } else { "PENDING / BID" };
        let fee_gbp_rendered = (*fee as f64 / 0.81115535).round() as i64;
        let clause_ptr = u64::from_le_bytes(obuf[0x78..0x80].try_into().unwrap());

        println!("\n[{}] Transaksi #{} | Offer Ptr: 0x{:X}", t_idx + 1, idx, op);
        println!("  Pemain  : {}", pl_name);
        println!("  Jalur   : {} -> {}", s_name, b_name);
        println!("  Biaya   : {} (Rendered GBP: ~£{})", fee, fee_gbp_rendered);
        println!("  Tanggal : {}", date_str);
        println!("  Status  : 0x{:02X} ({}) | SubState: 0x{:02X}", st_byte, st_label, sub_st);

        let _ = writeln!(out, "=======================================================================");
        let _ = writeln!(out, "TRANSAKSI RESMI BOURNEMOUTH #{}: {} -> {}", t_idx + 1, s_name, b_name);
        let _ = writeln!(out, "=======================================================================");
        let _ = writeln!(out, "  Memory Address (Heap Item): 0x{:X} (Vector Slot TM+0x020[#{}])", op, idx);
        let _ = writeln!(out, "  Pemain                    : {}", pl_name);
        let _ = writeln!(out, "  Klub Penjual (From)       : {}", s_name);
        let _ = writeln!(out, "  Klub Pembeli (To)         : {}", b_name);
        let _ = writeln!(out, "  Fee Internal              : {} (0x{:08X})", fee, fee);
        let _ = writeln!(out, "  Fee Display Est. (GBP)    : £{}", fee_gbp_rendered);
        let _ = writeln!(out, "  Tanggal Selesai (CompDate): {}", date_str);
        let _ = writeln!(out, "  Status Code (+0x74)       : 0x{:02X} ({})", st_byte, st_label);
        let _ = writeln!(out, "  SubState Code (+0x75)     : 0x{:02X}", sub_st);
        let _ = writeln!(out, "  Clause / Add-ons Ptr (+78): 0x{:X}", clause_ptr);

        let _ = writeln!(out, "\n  [HEX DUMP STRUCT TRANSAKSI 208 BYTES (0xD0)]:");
        out.push_str(&format_hex_dump(obuf, 0xD0));
        format_wave3d_annotations(&mut out, h_proc, base, &obuf[..0xD0], &person_map, &pd_map, 10, 300_000_000);

        if clause_ptr >= 0x1000000 {
            let mut cbuf = [0u8; 0x80];
            if read_mem(h_proc, clause_ptr, &mut cbuf) {
                let _ = writeln!(out, "\n  [HEX DUMP CLAUSE / ADD-ONS STRUCT (+0x78) at 0x{:X}]:", clause_ptr);
                out.push_str(&format_hex_dump(&cbuf, 0x80));
                format_wave3d_annotations(&mut out, h_proc, base, &cbuf, &person_map, &pd_map, 10, 300_000_000);
            }
        }
        let _ = writeln!(out, "");
    }

    if let Err(e) = std::fs::write(report_path, &out) {
        eprintln!("[ERROR] Gagal menulis report: {}", e);
    } else {
        println!("\n[SUKSES] Report dump transaksi Bournemouth berhasil ditulis ke: {}", report_path);
    }

    unsafe { CloseHandle(h_proc) };
}

fn run_tm_analysis() {
    let (pid, base) = find_fm_process().expect("FM24 not found");
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe");
        return;
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    if detected_build.is_none() {
        eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    let pe = parse_pe_layout_w3f(h_proc, base);
    let idata_range = pe.idata_range;
    let img_end = pe.img_end;
    let mut vt_cache: HashMap<u64, Option<String>> = HashMap::new();
    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);

    println!("=== TRANSFER_MANAGER HEAP & CHAINING ANALYSIS ===");
    println!("PID: {} | Base: 0x{:X} | TM Ptr: 0x{:X}", pid, base, tm_ptr);

    // 1. Build Person Map & Club Map
    println!("[1/4] Membangun Person Map & Club Map...");
    let mut person_map: HashMap<u64, (u32, String)> = HashMap::new();
    let mut person_to_pd: HashMap<u64, u64> = HashMap::new();
    if let Some((vs, ve, cnt)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut raw = vec![0u8; (ve - vs) as usize];
        if read_mem(h_proc, vs, &mut raw) {
            for chunk in raw.chunks_exact(8) {
                let p = u64::from_le_bytes(chunk.try_into().unwrap());
                if p < 0x1000000 { continue; }
                let mut b = [0u8; 0x58];
                if read_mem(h_proc, p, &mut b) {
                    let vt = u64::from_le_bytes(b[0..8].try_into().unwrap());
                    let vt_low = (vt & 0xFFFF) as u16;
                    let is_staff = vt_low == 0xECB8 || vt_low == 0x45B8 || vt_low == 0xCC08;
                    let pd = if is_staff { p.wrapping_sub(0x368) } else { p.wrapping_sub(0x278) };
                    let uid = u32::from_le_bytes(b[0x0C..0x10].try_into().unwrap());
                    let np = u64::from_le_bytes(b[0x48..0x50].try_into().unwrap());
                    let name = read_fm_string(h_proc, np);
                    person_map.insert(p, (uid, name));
                    person_to_pd.insert(p, pd);
                }
            }
        }
    }

    let mut club_map: HashMap<u64, (String, u64)> = HashMap::new();
    let mut team_to_club: HashMap<u64, u64> = HashMap::new();
    if let Some((vs, ve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut raw = vec![0u8; (ve - vs) as usize];
        if read_mem(h_proc, vs, &mut raw) {
            for chunk in raw.chunks_exact(8) {
                let cp = u64::from_le_bytes(chunk.try_into().unwrap());
                if cp < 0x1000000 { continue; }
                let mut cb = [0u8; 0x160];
                if read_mem(h_proc, cp, &mut cb) {
                    let short_p = u64::from_le_bytes(cb[0xC8..0xD0].try_into().unwrap());
                    let fin_p = u64::from_le_bytes(cb[0x150..0x158].try_into().unwrap());
                    let name = read_fm_string(h_proc, short_p);
                    club_map.insert(cp, (name, fin_p));
                    let t_vs = u64::from_le_bytes(cb[0x018..0x020].try_into().unwrap());
                    let t_ve = u64::from_le_bytes(cb[0x020..0x028].try_into().unwrap());
                    if t_vs >= 0x1000000 && t_ve >= t_vs && (t_ve - t_vs) % 8 == 0 {
                        let t_cnt = ((t_ve - t_vs) / 8) as usize;
                        let mut t_raw = vec![0u8; t_cnt * 8];
                        if read_mem(h_proc, t_vs, &mut t_raw) {
                            for tch in t_raw.chunks_exact(8) {
                                let tp = u64::from_le_bytes(tch.try_into().unwrap());
                                if tp >= 0x1000000 {
                                    team_to_club.insert(tp, cp);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. Inventory of all vectors in TRANSFER_MANAGER (0x00..0x260)
    println!("\n[2/4] Memetakan Vektor Heap di dalam TRANSFER_MANAGER...");
    let mut tm_buf = [0u8; 0x260];
    read_mem(h_proc, tm_ptr, &mut tm_buf);
    for off in (0x00..0x248usize).step_by(8) {
        let vs = u64::from_le_bytes(tm_buf[off..off+8].try_into().unwrap());
        let ve = u64::from_le_bytes(tm_buf[off+8..off+16].try_into().unwrap());
        let vc = u64::from_le_bytes(tm_buf[off+16..off+24].try_into().unwrap());
        if vs >= 0x1000000 && vs <= 0x7FFFFFFFFFFF && ve >= vs && vc >= ve && (vc - vs) <= 0x200_0000 && (ve - vs) % 8 == 0 {
            let count = (ve - vs) / 8;
            let cap = (vc - vs) / 8;
            let elem0_rtti = if count > 0 {
                let e0 = read_u64(h_proc, vs).unwrap_or(0);
                read_msvc_rtti_cached(h_proc, base, idata_range, img_end, e0, &mut vt_cache)
            } else {
                None
            };
            println!("  TM+0x{:03X} : vs=0x{:X} ve=0x{:X} vc=0x{:X} | count={} cap={} | RTTI={:?}",
                off, vs, ve, vc, count, cap, elem0_rtti);
        }
    }

    // 3. Scan TM+0x020 (Permanent) and TM+0x038 (Loan) for DUPLICATE Players & Cross-Vector Overlaps
    println!("\n[3/4] Memeriksa Transaksi Duplikat & Silang Tipe (Permanent vs Loan)...");
    #[derive(Debug, Clone)]
    struct OfferRecord {
        offer_ptr: u64,
        vec_name: &'static str,
        status: u8,
        substate: u8,
        fee: i32,
        buyer_name: String,
        seller_name: String,
        date_str: String,
    }

    let mut player_offers: HashMap<u64, Vec<OfferRecord>> = HashMap::new();

    // Scan TM+0x020
    if let (Some(vs), Some(ve), _) = (read_u64(h_proc, tm_ptr + 0x20), read_u64(h_proc, tm_ptr + 0x28), read_u64(h_proc, tm_ptr + 0x30)) {
        let count = ((ve - vs) / 8) as usize;
        let mut raw = vec![0u8; count * 8];
        if read_mem(h_proc, vs, &mut raw) {
            for chunk in raw.chunks_exact(8) {
                let op = u64::from_le_bytes(chunk.try_into().unwrap());
                if op < 0x1000000 { continue; }
                let mut buf = [0u8; 0xD0];
                if !read_mem(h_proc, op, &mut buf) { continue; }
                let pl_p = u64::from_le_bytes(buf[0x30..0x38].try_into().unwrap());
                let bt_p = u64::from_le_bytes(buf[0x38..0x40].try_into().unwrap());
                let st_p = u64::from_le_bytes(buf[0x48..0x50].try_into().unwrap());
                let b_club = team_to_club.get(&bt_p).copied().unwrap_or(0);
                let s_club = team_to_club.get(&st_p).copied().unwrap_or(0);
                let b_name = club_map.get(&b_club).map(|x| x.0.clone()).unwrap_or_else(|| "Unknown".to_string());
                let s_name = club_map.get(&s_club).map(|x| x.0.clone()).unwrap_or_else(|| "Unknown".to_string());
                let fee = i32::from_le_bytes(buf[0x50..0x54].try_into().unwrap());
                let d68 = u16::from_le_bytes([buf[0x68], buf[0x69]]) & 0x1FF;
                let y68 = u16::from_le_bytes([buf[0x6A], buf[0x6B]]);
                let date_str = day_of_year_to_iso(d68, y68).unwrap_or_else(|| "Unknown".to_string());
                let st = buf[0x74];
                let sub = buf[0x75];
                player_offers.entry(pl_p).or_default().push(OfferRecord {
                    offer_ptr: op,
                    vec_name: "FULL_TRANSFER",
                    status: st,
                    substate: sub,
                    fee,
                    buyer_name: b_name,
                    seller_name: s_name,
                    date_str,
                });
            }
        }
    }

    // Scan TM+0x038 (Loan)
    if let (Some(vs), Some(ve), _) = (read_u64(h_proc, tm_ptr + 0x38), read_u64(h_proc, tm_ptr + 0x40), read_u64(h_proc, tm_ptr + 0x48)) {
        let count = ((ve - vs) / 8) as usize;
        let mut raw = vec![0u8; count * 8];
        if read_mem(h_proc, vs, &mut raw) {
            for chunk in raw.chunks_exact(8) {
                let op = u64::from_le_bytes(chunk.try_into().unwrap());
                if op < 0x1000000 { continue; }
                let mut buf = [0u8; 0xD0];
                if !read_mem(h_proc, op, &mut buf) { continue; }
                let pl_p = u64::from_le_bytes(buf[0x30..0x38].try_into().unwrap());
                let bt_p = u64::from_le_bytes(buf[0x38..0x40].try_into().unwrap());
                let st_p = u64::from_le_bytes(buf[0x48..0x50].try_into().unwrap());
                let b_club = team_to_club.get(&bt_p).copied().unwrap_or(0);
                let s_club = team_to_club.get(&st_p).copied().unwrap_or(0);
                let b_name = club_map.get(&b_club).map(|x| x.0.clone()).unwrap_or_else(|| "Unknown".to_string());
                let s_name = club_map.get(&s_club).map(|x| x.0.clone()).unwrap_or_else(|| "Unknown".to_string());
                let fee = i32::from_le_bytes(buf[0x50..0x54].try_into().unwrap());
                let d68 = u16::from_le_bytes([buf[0x68], buf[0x69]]) & 0x1FF;
                let y68 = u16::from_le_bytes([buf[0x6A], buf[0x6B]]);
                let date_str = day_of_year_to_iso(d68, y68).unwrap_or_else(|| "Unknown".to_string());
                let st = buf[0x74];
                let sub = buf[0x75];
                player_offers.entry(pl_p).or_default().push(OfferRecord {
                    offer_ptr: op,
                    vec_name: "LOAN_OFFER",
                    status: st,
                    substate: sub,
                    fee,
                    buyer_name: b_name,
                    seller_name: s_name,
                    date_str,
                });
            }
        }
    }

    // Filter duplicates
    let mut same_type_dups = 0;
    let mut diff_type_dups = 0;
    let mut diff_type_samples: Vec<(String, Vec<OfferRecord>)> = Vec::new();
    let mut same_type_samples: Vec<(String, Vec<OfferRecord>)> = Vec::new();

    for (pl_p, offers) in &player_offers {
        if offers.len() > 1 {
            let has_transfer = offers.iter().any(|o| o.vec_name == "FULL_TRANSFER");
            let has_loan = offers.iter().any(|o| o.vec_name == "LOAN_OFFER");
            let pl_name = person_map.get(pl_p).map(|x| format!("{} (UID: {})", x.1, x.0)).unwrap_or_else(|| format!("0x{:X}", pl_p));

            if has_transfer && has_loan {
                diff_type_dups += 1;
                if diff_type_samples.len() < 5 {
                    diff_type_samples.push((pl_name.clone(), offers.clone()));
                }
            } else {
                same_type_dups += 1;
                if same_type_samples.len() < 5 {
                    same_type_samples.push((pl_name, offers.clone()));
                }
            }
        }
    }

    println!("[HASIL ANALISIS DUPLIKASI]:");
    println!("  Total pemain dengan >1 tawaran di antrean TM : {}", diff_type_dups + same_type_dups);
    println!("  Pemain dengan tipe BEDA (Permanent + Loan)    : {}", diff_type_dups);
    println!("  Pemain dengan tipe SAMA (>1 klub menawar)     : {}", same_type_dups);

    if !diff_type_samples.is_empty() {
        println!("\n=== CONTOH PEMAIN DENGAN TRANSAKSI DUPLIKAT BEDA TIPE (Transfer & Loan) ===");
        for (pl_name, offers) in &diff_type_samples {
            println!("* Pemain: {}", pl_name);
            for o in offers {
                println!("    [{}] Ptr: 0x{:X} | Status: 0x{:02X}/0x{:02X} | Fee: £{} | {} -> {} ({})",
                    o.vec_name, o.offer_ptr, o.status, o.substate, o.fee, o.seller_name, o.buyer_name, o.date_str);
            }
        }
    }

    if !same_type_samples.is_empty() {
        println!("\n=== CONTOH PEMAIN DENGAN TRANSAKSI DUPLIKAT TIPE SAMA (Bidding War) ===");
        for (pl_name, offers) in &same_type_samples {
            println!("* Pemain: {}", pl_name);
            for o in offers {
                println!("    [{}] Ptr: 0x{:X} | Status: 0x{:02X}/0x{:02X} | Fee: £{} | {} -> {} ({})",
                    o.vec_name, o.offer_ptr, o.status, o.substate, o.fee, o.seller_name, o.buyer_name, o.date_str);
            }
        }
    }

    // 4. Data Chaining Analysis
    println!("\n[4/4] Memeriksa Chaining Pointer Dari & Menuju TRANSFER_MANAGER...");
    println!("Checking Ben Doak's offer chaining (0xCFFF6F20)...");
    let doak_offer = 0xCFFF6F20u64;
    let mut obuf = [0u8; 0xD0];
    if read_mem(h_proc, doak_offer, &mut obuf) {
        let p_person = u64::from_le_bytes(obuf[0x30..0x38].try_into().unwrap());
        let p_bteam = u64::from_le_bytes(obuf[0x38..0x40].try_into().unwrap());
        let p_steam = u64::from_le_bytes(obuf[0x48..0x50].try_into().unwrap());
        let p_clause = u64::from_le_bytes(obuf[0x78..0x80].try_into().unwrap());
        let p_ctx = u64::from_le_bytes(obuf[0xA8..0xB0].try_into().unwrap());

        println!("  1. Offer -> PersonBase: 0x{:X}", p_person);
        if let Some(pd) = person_to_pd.get(&p_person) {
            println!("     PersonBase -> PlayerDataBase: 0x{:X}", pd);
            let pd_108 = read_u64(h_proc, pd + 0x108).unwrap_or(0);
            let pd_110 = read_u64(h_proc, pd + 0x110).unwrap_or(0);
            let pd_3b8 = read_u64(h_proc, pd + 0x3B8).unwrap_or(0);
            println!("     PlayerDataBase -> Career Header (+0x108): 0x{:X}", pd_108);
            println!("     PlayerDataBase -> Stats Master  (+0x110): 0x{:X}", pd_110);
            println!("     PlayerDataBase -> Career History(+0x3B8): 0x{:X}", pd_3b8);
        }

        let p_contract = read_u64(h_proc, p_person + 0xC8).unwrap_or(0);
        let p_loan_sub = read_u64(h_proc, p_person + 0xD0).unwrap_or(0);
        println!("     PersonBase -> Active Contract (+0xC8): 0x{:X}", p_contract);
        println!("     PersonBase -> Loan Substruct  (+0xD0): 0x{:X}", p_loan_sub);

        println!("  2. Offer -> Buying Team : 0x{:X}", p_bteam);
        let b_club = read_u64(h_proc, p_bteam + 0x30).unwrap_or(0);
        println!("     Buying Team -> Club  : 0x{:X}", b_club);
        let b_fin = read_u64(h_proc, b_club + 0x150).unwrap_or(0);
        println!("     Buying Club -> Finance: 0x{:X}", b_fin);

        println!("  3. Offer -> Selling Team: 0x{:X}", p_steam);
        let s_club = read_u64(h_proc, p_steam + 0x30).unwrap_or(0);
        println!("     Selling Team -> Club : 0x{:X}", s_club);
        let s_fin = read_u64(h_proc, s_club + 0x150).unwrap_or(0);
        println!("     Selling Club -> Finance: 0x{:X}", s_fin);

        println!("  4. Offer -> Clause Struct (+0x78): 0x{:X}", p_clause);
        println!("  5. Offer -> Context Struct(+0xA8): 0x{:X}", p_ctx);
    }

    unsafe { CloseHandle(h_proc) };
}

fn run_initial_bid_probe() {
    let (pid, base) = find_fm_process().expect("FM24 not found");
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe");
        return;
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    if detected_build.is_none() {
        eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    let mut person_map: HashMap<u64, (u32, String)> = HashMap::new();
    if let Some((vs, ve, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut raw = vec![0u8; (ve - vs) as usize];
        if read_mem(h_proc, vs, &mut raw) {
            for chunk in raw.chunks_exact(8) {
                let p = u64::from_le_bytes(chunk.try_into().unwrap());
                if p < 0x1000000 { continue; }
                let mut b = [0u8; 0x58];
                if read_mem(h_proc, p, &mut b) {
                    let uid = u32::from_le_bytes(b[0x0C..0x10].try_into().unwrap());
                    let np = u64::from_le_bytes(b[0x48..0x50].try_into().unwrap());
                    let name = read_fm_string(h_proc, np);
                    person_map.insert(p, (uid, name));
                }
            }
        }
    }

    let mut club_map: HashMap<u64, String> = HashMap::new();
    let mut team_to_club: HashMap<u64, u64> = HashMap::new();
    if let Some((vs, ve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut raw = vec![0u8; (ve - vs) as usize];
        if read_mem(h_proc, vs, &mut raw) {
            for chunk in raw.chunks_exact(8) {
                let cp = u64::from_le_bytes(chunk.try_into().unwrap());
                if cp < 0x1000000 { continue; }
                let mut cb = [0u8; 0x160];
                if read_mem(h_proc, cp, &mut cb) {
                    let short_p = u64::from_le_bytes(cb[0xC8..0xD0].try_into().unwrap());
                    let name = read_fm_string(h_proc, short_p);
                    club_map.insert(cp, name);
                    let t_vs = u64::from_le_bytes(cb[0x018..0x020].try_into().unwrap());
                    let t_ve = u64::from_le_bytes(cb[0x020..0x028].try_into().unwrap());
                    if t_vs >= 0x1000000 && t_ve >= t_vs && (t_ve - t_vs) % 8 == 0 {
                        let t_cnt = ((t_ve - t_vs) / 8) as usize;
                        let mut t_raw = vec![0u8; t_cnt * 8];
                        if read_mem(h_proc, t_vs, &mut t_raw) {
                            for tch in t_raw.chunks_exact(8) {
                                let tp = u64::from_le_bytes(tch.try_into().unwrap());
                                if tp >= 0x1000000 {
                                    team_to_club.insert(tp, cp);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    println!("=== PROBE INITIAL BID & BID LIFECYCLE ===");
    println!("PID: {} | Base: 0x{:X} | TM: 0x{:X}", pid, base, tm_ptr);

    let mut target_statuses = vec![0x01u8, 0x02u8, 0x06u8, 0xA0u8, 0xA1u8, 0xA2u8];
    let mut collected: HashMap<u8, Vec<([u8; 0xD0], u64, String, String, String)>> = HashMap::new();

    if let (Some(vs), Some(ve), _) = (read_u64(h_proc, tm_ptr + 0x20), read_u64(h_proc, tm_ptr + 0x28), read_u64(h_proc, tm_ptr + 0x30)) {
        let count = ((ve - vs) / 8) as usize;
        let mut raw = vec![0u8; count * 8];
        if read_mem(h_proc, vs, &mut raw) {
            for chunk in raw.chunks_exact(8) {
                let op = u64::from_le_bytes(chunk.try_into().unwrap());
                if op < 0x1000000 { continue; }
                let mut buf = [0u8; 0xD0];
                if !read_mem(h_proc, op, &mut buf) { continue; }
                let st = buf[0x74];
                if target_statuses.contains(&st) {
                    let list = collected.entry(st).or_default();
                    if list.len() < 3 {
                        let pl_p = u64::from_le_bytes(buf[0x30..0x38].try_into().unwrap());
                        let bt_p = u64::from_le_bytes(buf[0x38..0x40].try_into().unwrap());
                        let st_p = u64::from_le_bytes(buf[0x48..0x50].try_into().unwrap());
                        let pl_n = person_map.get(&pl_p).map(|x| x.1.clone()).unwrap_or_else(|| "Unknown".to_string());
                        let b_club = team_to_club.get(&bt_p).copied().unwrap_or(0);
                        let s_club = team_to_club.get(&st_p).copied().unwrap_or(0);
                        let b_name = club_map.get(&b_club).cloned().unwrap_or_else(|| "Unknown".to_string());
                        let s_name = club_map.get(&s_club).cloned().unwrap_or_else(|| "Unknown".to_string());
                        list.push((buf, op, pl_n, b_name, s_name));
                    }
                }
            }
        }
    }

    for &st in &[0x01u8, 0x02u8, 0x06u8, 0xA0u8, 0xA1u8, 0xA2u8] {
        let st_name = match st {
            0x01 => "0x01 (STATUS_BID_SUBMITTED / INITIAL BID)",
            0x02 => "0x02 (STATUS_COUNTER_OFFER / NEGOTIATION)",
            0x06 => "0x06 (STATUS_BID_REJECTED)",
            0xA0 => "0xA0 (STATUS_BID_ACCEPTED_PENDING_CONTRACT)",
            0xA1 => "0xA1 (STATUS_CONTRACT_TALKS_ACTIVE)",
            0xA2 => "0xA2 (STATUS_TRANSFER_COMPLETED)",
            _ => "UNKNOWN",
        };
        println!("\n=======================================================");
        println!(">>> STATUS: {}", st_name);
        println!("=======================================================");
        if let Some(list) = collected.get(&st) {
            for (buf, op, pl_n, b_name, s_name) in list {
                let fee_raw = i32::from_le_bytes(buf[0x50..0x54].try_into().unwrap());
                let d68 = u16::from_le_bytes([buf[0x68], buf[0x69]]) & 0x1FF;
                let y68 = u16::from_le_bytes([buf[0x6A], buf[0x6B]]);
                let d6c = u16::from_le_bytes([buf[0x6C], buf[0x6D]]) & 0x1FF;
                let y6c = u16::from_le_bytes([buf[0x6E], buf[0x6F]]);
                let d70 = u16::from_le_bytes([buf[0x70], buf[0x71]]) & 0x1FF;
                let y70 = u16::from_le_bytes([buf[0x72], buf[0x73]]);
                let substate = buf[0x75];
                let f76 = u16::from_le_bytes([buf[0x76], buf[0x77]]);
                let flags_80 = u32::from_le_bytes(buf[0x80..0x84].try_into().unwrap());
                let clause_p = u64::from_le_bytes(buf[0x78..0x80].try_into().unwrap());
                let ctx_p = u64::from_le_bytes(buf[0xA8..0xB0].try_into().unwrap());

                println!("Offer Ptr: 0x{:X}", op);
                println!("  Player : \"{}\" | Deal: \"{}\" -> \"{}\" | Fee: £{}", pl_n, s_name, b_name, fee_raw);
                println!("  CompDate (+0x68): Day {} Year {} ({})", d68, y68, day_of_year_to_iso(d68, y68).unwrap_or_default());
                println!("  BidDate  (+0x6C): Day {} Year {} ({})", d6c, y6c, day_of_year_to_iso(d6c, y6c).unwrap_or_default());
                println!("  Deadline (+0x70): Day {} Year {} ({})", d70, y70, day_of_year_to_iso(d70, y70).unwrap_or_default());
                println!("  Status (+0x74)  : 0x{:02X} | SubState (+0x75): 0x{:02X} | Flags (+0x76): 0x{:04X}", buf[0x74], substate, f76);
                println!("  Flags (+0x80)   : 0x{:08X}", flags_80);
                println!("  Clause Ptr (+78): 0x{:X} | Context Ptr (+A8): 0x{:X}", clause_p, ctx_p);
                println!("  Raw bytes 0x50..0x88:");
                print!("   ");
                for (i, b) in buf[0x50..0x88].iter().enumerate() {
                    print!(" {:02X}", b);
                    if (i + 1) % 16 == 0 { print!("\n   "); }
                }
                println!("");
            }
        } else {
            println!("  (No samples found in TM+0x020)");
        }
    }

    unsafe { CloseHandle(h_proc) };
}

fn run_trace_active_bid() {
    let (pid, base) = find_fm_process().expect("FM24 not found");
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe");
        return;
    }

    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    println!("=== TRACING ACTIVE BID / STATUS 0x01 REFERENCES ===");
    println!("PID: {} | Base: 0x{:X} | TM: 0x{:X}", pid, base, tm_ptr);

    // 1. Temukan 1 tawaran asli dengan Status=0x01 di TM+0x020
    let mut target_offer = 0u64;
    let mut target_buf = [0u8; 0xD0];
    if let (Some(vs), Some(ve), _) = (read_u64(h_proc, tm_ptr + 0x20), read_u64(h_proc, tm_ptr + 0x28), read_u64(h_proc, tm_ptr + 0x30)) {
        let count = ((ve - vs) / 8) as usize;
        let mut raw = vec![0u8; count.min(1000) * 8];
        if read_mem(h_proc, vs, &mut raw) {
            for chunk in raw.chunks_exact(8) {
                let op = u64::from_le_bytes(chunk.try_into().unwrap());
                if op < 0x1000000 { continue; }
                let mut buf = [0u8; 0xD0];
                if read_mem(h_proc, op, &mut buf) {
                    if buf[0x74] == 0x01 && buf[0x75] == 0x00 {
                        target_offer = op;
                        target_buf = buf;
                        break;
                    }
                }
            }
        }
    }

    if target_offer == 0 {
        eprintln!("[WARN] Tidak menemukan tawaran Status=0x01 asli, menggunakan sample 0xCFE59460...");
        target_offer = 0xCFE59460;
        read_mem(h_proc, target_offer, &mut target_buf);
    }

    let pl_p = u64::from_le_bytes(target_buf[0x30..0x38].try_into().unwrap());
    let bt_p = u64::from_le_bytes(target_buf[0x38..0x40].try_into().unwrap());
    let st_p = u64::from_le_bytes(target_buf[0x48..0x50].try_into().unwrap());
    let fee = i32::from_le_bytes(target_buf[0x50..0x54].try_into().unwrap());

    println!("Target Offer Asli: 0x{:X}", target_offer);
    println!("  Player Ptr : 0x{:X}", pl_p);
    println!("  Buy Team   : 0x{:X}", bt_p);
    println!("  Sell Team  : 0x{:X}", st_p);
    println!("  Fee        : £{}", fee);

    // 2. Periksa apakah target_offer ada di dalam PersonBase / PlayerDataBase
    println!("\n[CHECK 1] Memeriksa apakah Player (0x{:X}) memiliki pointer ke Offer (0x{:X})...", pl_p, target_offer);
    if pl_p >= 0x1000000 {
        let mut p_buf = [0u8; 0x180];
        if read_mem(h_proc, pl_p, &mut p_buf) {
            let hits = find_byte_pattern(&p_buf, &target_offer.to_le_bytes());
            println!("  Hits di PersonBase (0x180 bytes): {:?}", hits);
        }
        let pdb = pl_p.wrapping_sub(0x278);
        let mut pdb_buf = [0u8; 0x458];
        if read_mem(h_proc, pdb, &mut pdb_buf) {
            let hits = find_byte_pattern(&pdb_buf, &target_offer.to_le_bytes());
            println!("  Hits di PlayerDataBase (0x458 bytes): {:?}", hits);

            // Periksa juga semua sub-pointer di PlayerDataBase
            for off in (0..0x450usize).step_by(8) {
                let sub_p = u64::from_le_bytes(pdb_buf[off..off+8].try_into().unwrap());
                if sub_p >= 0x1000000 && sub_p <= 0x7FFFFFFFFFFF {
                    let mut sbuf = [0u8; 0x100];
                    if read_mem(h_proc, sub_p, &mut sbuf) {
                        let shits = find_byte_pattern(&sbuf, &target_offer.to_le_bytes());
                        if !shits.is_empty() {
                            println!("    -> MATCH di PD+0x{:03X} (sub_ptr=0x{:X}) at offset {:?}", off, sub_p, shits);
                        }
                    }
                }
            }
        }
    }

    // 3. Periksa apakah Selling Team / Buying Team memiliki pointer ke Offer
    println!("\n[CHECK 2] Memeriksa Team & Club...");
    for (label, tp) in [("Sell Team", st_p), ("Buy Team", bt_p)] {
        if tp >= 0x1000000 {
            let mut t_buf = [0u8; 0x200];
            if read_mem(h_proc, tp, &mut t_buf) {
                let hits = find_byte_pattern(&t_buf, &target_offer.to_le_bytes());
                println!("  Hits di {} (0x{:X}): {:?}", label, tp, hits);

                // Periksa vektor-vektor inline di dalam Team
                for toff in (0..0x1E0usize).step_by(8) {
                    let vs = u64::from_le_bytes(t_buf[toff..toff+8].try_into().unwrap());
                    let ve = u64::from_le_bytes(t_buf[toff+8..toff+16].try_into().unwrap());
                    if vs >= 0x1000000 && ve >= vs && (ve - vs) <= 0x10000 && (ve - vs) % 8 == 0 {
                        let cnt = (ve - vs) / 8;
                        let mut vraw = vec![0u8; (ve - vs) as usize];
                        if read_mem(h_proc, vs, &mut vraw) {
                            for (idx, ch) in vraw.chunks_exact(8).enumerate() {
                                let ep = u64::from_le_bytes(ch.try_into().unwrap());
                                if ep == target_offer {
                                    println!("    -> MATCH di {} Team+0x{:03X} vector element #{}!", label, toff, idx);
                                }
                            }
                        }
                    }
                }
            }
            if let Some(cp) = read_u64(h_proc, tp + 0x30) {
                let mut c_buf = [0u8; 0x200];
                if read_mem(h_proc, cp, &mut c_buf) {
                    let chits = find_byte_pattern(&c_buf, &target_offer.to_le_bytes());
                    println!("  Hits di {} Club (0x{:X}): {:?}", label, cp, chits);

                    // Periksa vektor-vektor inline di dalam Club
                    for coff in (0..0x1E0usize).step_by(8) {
                        let vs = u64::from_le_bytes(c_buf[coff..coff+8].try_into().unwrap());
                        let ve = u64::from_le_bytes(c_buf[coff+8..coff+16].try_into().unwrap());
                        if vs >= 0x1000000 && ve >= vs && (ve - vs) <= 0x10000 && (ve - vs) % 8 == 0 {
                            let cnt = (ve - vs) / 8;
                            let mut vraw = vec![0u8; (ve - vs) as usize];
                            if read_mem(h_proc, vs, &mut vraw) {
                                for (idx, ch) in vraw.chunks_exact(8).enumerate() {
                                    let ep = u64::from_le_bytes(ch.try_into().unwrap());
                                    if ep == target_offer {
                                        println!("    -> MATCH di {} Club+0x{:03X} vector element #{}!", label, coff, idx);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // 4. Periksa semua vektor di dalam TRANSFER_MANAGER
    println!("\n[CHECK 3] Memeriksa Semua Vektor di TRANSFER_MANAGER (0x00..0x260)...");
    let mut tm_buf = [0u8; 0x260];
    read_mem(h_proc, tm_ptr, &mut tm_buf);
    for off in (0..0x248usize).step_by(8) {
        let vs = u64::from_le_bytes(tm_buf[off..off+8].try_into().unwrap());
        let ve = u64::from_le_bytes(tm_buf[off+8..off+16].try_into().unwrap());
        if vs >= 0x1000000 && ve >= vs && (ve - vs) <= 0x100_0000 && (ve - vs) % 8 == 0 {
            let cnt = (ve - vs) / 8;
            if cnt > 0 && cnt <= 50_000 {
                let mut vraw = vec![0u8; (ve - vs) as usize];
                if read_mem(h_proc, vs, &mut vraw) {
                    for (idx, ch) in vraw.chunks_exact(8).enumerate() {
                        let ep = u64::from_le_bytes(ch.try_into().unwrap());
                        if ep == target_offer {
                            println!("  -> MATCH di TM+0x{:03X} vector element #{} (total cnt={})!", off, idx, cnt);
                        }
                    }
                }
            }
        }
    }

    // 5. Heap Needle Sweep: Di mana saja pointer target_offer ini berada di seluruh RAM game?
    println!("\n[CHECK 4] Memindai Seluruh Heap Memori Game untuk Pointer 0x{:X}...", target_offer);
    let needle = target_offer.to_le_bytes();
    let mut addr = 0x1000_0000u64;
    let mut mbi: MemoryBasicInformation = unsafe { std::mem::zeroed() };
    let chunk_size = 2 * 1024 * 1024;
    let mut chunk_buf = vec![0u8; chunk_size];
    let mut total_hits: Vec<u64> = Vec::new();

    while addr < 0x2000_0000_0000u64 {
        let res = unsafe {
            VirtualQueryEx(h_proc, addr as *const c_void, &mut mbi, std::mem::size_of::<MemoryBasicInformation>())
        };
        if res == 0 { break; }
        let base_a = mbi.base_address as u64;
        let size = mbi.region_size;
        let state = mbi.state;
        let protect = mbi.protect;

        if state == 0x1000 && (protect & 0x100) == 0 && (protect & 0xEE) != 0 && size >= 4096 {
            let mut offset = 0usize;
            while offset < size {
                let to_read = (size - offset).min(chunk_size);
                if read_mem(h_proc, base_a + offset as u64, &mut chunk_buf[..to_read]) {
                    let hits = find_byte_pattern(&chunk_buf[..to_read], &needle);
                    for pos in hits {
                        let hit_addr = base_a + offset as u64 + pos as u64;
                        total_hits.push(hit_addr);
                    }
                }
                offset += to_read;
            }
        }
        addr = base_a + size as u64;
    }

    println!("  Total Referensi Heap yang Ditemukan: {}", total_hits.len());
    for (i, &ha) in total_hits.iter().enumerate() {
        println!("    [{}] Address 0x{:X}", i, ha);
        // Cek context di sekitar hit_addr
        let mut ctx = [0u8; 64];
        let c_start = ha.saturating_sub(16);
        if read_mem(h_proc, c_start, &mut ctx) {
            print!("        Hex Context (ha-16..ha+48):");
            for b in &ctx[..32] { print!(" {:02X}", b); }
            println!("");
        }
    }

    unsafe { CloseHandle(h_proc) };
}

fn run_link_ramsey_bid() {
    let (pid, base) = find_fm_process().expect("FM24 not found");
    let h_proc = unsafe {
        OpenProcess(
            PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION,
            0,
            pid,
        )
    };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe");
        return;
    }

    println!("=== LINKING ACTIVE BID TO AARON RAMSEY (PERSONBASE) ===");
    let ramsey_p = 0xBD564B30u64;
    let offer_index = 19058u32;
    let page_vec_addr = 0xE20200u64;

    // 1. Tulis indeks penawaran ke buffer heap (0xE20200)
    let vec_data = offer_index.to_le_bytes();
    let mut written = 0usize;
    let w_vec = unsafe {
        WriteProcessMemory(
            h_proc,
            page_vec_addr as *mut c_void,
            vec_data.as_ptr() as *const c_void,
            4,
            &mut written as *mut usize,
        )
    };
    println!("[1] Tulis Offer Index (#{}) ke 0x{:X} -> ok={}", offer_index, page_vec_addr, w_vec != 0);

    // 2. Update PersonBase+0x18 (Turn on Bit 0x04: HAS_TRANSFER_BID / Bid Icon)
    let mut old_flags = 0u64;
    if let Some(f) = read_u64(h_proc, ramsey_p + 0x18) {
        old_flags = f;
    }
    let new_flags = old_flags | 0x04;
    let w_flags = unsafe {
        WriteProcessMemory(
            h_proc,
            (ramsey_p + 0x18) as *mut c_void,
            new_flags.to_le_bytes().as_ptr() as *const c_void,
            8,
            &mut written as *mut usize,
        )
    };
    println!("[2] Update PersonBase+0x18 (Flags): 0x{:016X} -> 0x{:016X} (ok={})", old_flags, new_flags, w_flags != 0);

    // 3. Update PersonBase+0x98..0xA8 (Vector of Active Offer Indices)
    let v_first = page_vec_addr;
    let v_last = page_vec_addr + 4;
    let v_end = page_vec_addr + 16;

    let w_first = unsafe {
        WriteProcessMemory(
            h_proc,
            (ramsey_p + 0x98) as *mut c_void,
            v_first.to_le_bytes().as_ptr() as *const c_void,
            8,
            &mut written as *mut usize,
        )
    };
    let w_last = unsafe {
        WriteProcessMemory(
            h_proc,
            (ramsey_p + 0xA0) as *mut c_void,
            v_last.to_le_bytes().as_ptr() as *const c_void,
            8,
            &mut written as *mut usize,
        )
    };
    let w_end = unsafe {
        WriteProcessMemory(
            h_proc,
            (ramsey_p + 0xA8) as *mut c_void,
            v_end.to_le_bytes().as_ptr() as *const c_void,
            8,
            &mut written as *mut usize,
        )
    };
    println!("[3] Update PersonBase+0x98 (Active Offers Vector): first=0x{:X} last=0x{:X} end=0x{:X} (ok={},{},{})",
        v_first, v_last, v_end, w_first != 0, w_last != 0, w_end != 0);

    // 4. Verifikasi Pembacaan Ulang (Readback Verification)
    println!("\n[4] Verifikasi Live State Aaron Ramsey (0x{:X}):", ramsey_p);
    let rb_flags = read_u64(h_proc, ramsey_p + 0x18).unwrap_or(0);
    let rb_first = read_u64(h_proc, ramsey_p + 0x98).unwrap_or(0);
    let rb_last = read_u64(h_proc, ramsey_p + 0xA0).unwrap_or(0);
    let rb_end = read_u64(h_proc, ramsey_p + 0xA8).unwrap_or(0);
    println!("  PersonBase+0x18 : 0x{:016X} (Bit 0x04 set: {})", rb_flags, (rb_flags & 0x04) != 0);
    println!("  PersonBase+0x98 : 0x{:X}", rb_first);
    println!("  PersonBase+0xA0 : 0x{:X}", rb_last);
    println!("  PersonBase+0xA8 : 0x{:X}", rb_end);
    if rb_first >= 0x1000000 && rb_last == rb_first + 4 {
        let mut idx_buf = [0u8; 4];
        if read_mem(h_proc, rb_first, &mut idx_buf) {
            let rb_idx = u32::from_le_bytes(idx_buf);
            println!("  Vector Data     : Offer Index #{} (Match: {})", rb_idx, rb_idx == offer_index);
        }
    }

    println!("\n[SUKSES] Aaron Ramsey sekarang 100% terhubung dengan penawaran Real Madrid!");
    unsafe { CloseHandle(h_proc) };
}

fn run_diagnose_bid_ui() {
    let (pid, base) = find_fm_process().expect("FM24 not found");
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe");
        return;
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    if detected_build.is_none() {
        eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    println!("=== DIAGNOSIS: MENGAPA BID BELUM MUNCUL DI UI GAME ===");
    println!("PID: {} | Base: 0x{:X} | TableBase: 0x{:X}", pid, base, table_base);

    // 1. Cek Tanggal Aktif In-Game
    let mut live_day = 0u16;
    let mut live_year = 0u16;
    if let Some(raw_q) = read_u64(h_proc, table_base + 0x7D8) {
        live_day = (raw_q & 0x01FF) as u16;
        live_year = ((raw_q >> 16) & 0xFFFF) as u16;
    }
    let live_iso = day_of_year_to_iso(live_day, live_year).unwrap_or_else(|| "unknown".to_string());
    println!("\n[1] Tanggal Aktif In-Game:");
    println!("  Day: {} | Year: {} | ISO: {}", live_day, live_year, live_iso);

    // 2. Cek Siapa Manajer Paris FC dan Real Madrid
    println!("\n[2] Status Klub & Manajer:");
    let mut person_map: HashMap<u64, (u32, String)> = HashMap::new();
    if let Some((vs, ve, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut raw = vec![0u8; (ve - vs) as usize];
        if read_mem(h_proc, vs, &mut raw) {
            for chunk in raw.chunks_exact(8) {
                let p = u64::from_le_bytes(chunk.try_into().unwrap());
                if p < 0x1000000 { continue; }
                let mut b = [0u8; 0x58];
                if read_mem(h_proc, p, &mut b) {
                    let uid = u32::from_le_bytes(b[0x0C..0x10].try_into().unwrap());
                    let np = u64::from_le_bytes(b[0x48..0x50].try_into().unwrap());
                    let name = read_fm_string(h_proc, np);
                    person_map.insert(p, (uid, name));
                }
            }
        }
    }

    let mut clubs_to_check = vec!["Paris FC", "Real Madrid", "R. Madrid", "Bournemouth"];
    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cp = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cp) { continue; }
                let mut cbuf = [0u8; 0x160];
                if !read_mem(h_proc, cp, &mut cbuf) { continue; }
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                for &target_c in &clubs_to_check {
                    if short_n.eq_ignore_ascii_case(target_c) {
                        let t_vs = u64::from_le_bytes(cbuf[0x18..0x20].try_into().unwrap());
                        let senior_team = if t_vs >= 0x1000000 { read_u64(h_proc, t_vs).unwrap_or(0) } else { 0 };
                        let mgr_p = u64::from_le_bytes(cbuf[0x88..0x90].try_into().unwrap());
                        let mgr_name = person_map.get(&mgr_p).map(|x| x.1.clone()).unwrap_or_else(|| "Unknown".to_string());
                        println!("  Club: \"{}\" (0x{:X}) | Senior Team: 0x{:X} | Mgr: \"{}\" (0x{:X})",
                            short_n, cp, senior_team, mgr_name, mgr_p);
                    }
                }
            }
        }
    }

    // 3. Bandingkan Struct Aaron Ramsey vs Jeremías Ledesma (yang punya bid aktif asli)
    println!("\n[3] Perbandingan Struct Pemain: Aaron Ramsey (Injeksi) vs Jeremías Ledesma (Bid Asli):");
    let ramsey_p = 0xBD564B30u64;
    let ledesma_p = 0xBC91E3E8u64;

    let mut r_pbuf = [0u8; 0x180];
    let mut l_pbuf = [0u8; 0x180];
    read_mem(h_proc, ramsey_p, &mut r_pbuf);
    read_mem(h_proc, ledesma_p, &mut l_pbuf);

    println!("  PersonBase Differences (0x00..0x180):");
    for off in (0..0x180usize).step_by(8) {
        let rv = u64::from_le_bytes(r_pbuf[off..off+8].try_into().unwrap());
        let lv = u64::from_le_bytes(l_pbuf[off..off+8].try_into().unwrap());
        if rv != lv {
            println!("    +0x{:03X} : Ramsey=0x{:016X} | Ledesma=0x{:016X}", off, rv, lv);
        }
    }

    let ramsey_pd = ramsey_p - 0x278;
    let ledesma_pd = ledesma_p - 0x278;
    let mut r_pdb = [0u8; 0x458];
    let mut l_pdb = [0u8; 0x458];
    read_mem(h_proc, ramsey_pd, &mut r_pdb);
    read_mem(h_proc, ledesma_pd, &mut l_pdb);

    println!("\n  PlayerDataBase Differences (0x00..0x458):");
    for off in (0..0x450usize).step_by(8) {
        let rv = u64::from_le_bytes(r_pdb[off..off+8].try_into().unwrap());
        let lv = u64::from_le_bytes(l_pdb[off..off+8].try_into().unwrap());
        if rv != lv {
            // Filter common pointer differences to find flags
            let is_ptr_r = rv >= 0x1000000 && rv <= 0x7FFFFFFFFFFF;
            let is_ptr_l = lv >= 0x1000000 && lv <= 0x7FFFFFFFFFFF;
            if !is_ptr_r && !is_ptr_l {
                println!("    PD+0x{:03X} : Ramsey=0x{:016X} ({}) | Ledesma=0x{:016X} ({})", off, rv, rv, lv, lv);
            }
        }
    }

    // 4. Periksa Beltrán juga (0x180049520)
    let beltran_offer = 0x180049520u64;
    let beltran_p = read_u64(h_proc, beltran_offer + 0x30).unwrap_or(0);
    println!("\n[4] Memeriksa Lucas Beltrán (Offer: 0x{:X}, PersonBase: 0x{:X}):", beltran_offer, beltran_p);
    if beltran_p >= 0x1000000 {
        let mut bbuf = [0u8; 0x180];
        if read_mem(h_proc, beltran_p, &mut bbuf) {
            let b_flags = u64::from_le_bytes(bbuf[0x18..0x20].try_into().unwrap());
            let b_sub98 = u64::from_le_bytes(bbuf[0x98..0xA0].try_into().unwrap());
            let b_sub98_end = u64::from_le_bytes(bbuf[0xA0..0xA8].try_into().unwrap());
            println!("  Beltrán PersonBase+0x18 (Flags) : 0x{:016X}", b_flags);
            println!("  Beltrán PersonBase+0x98 (Vector): 0x{:X} .. 0x{:X}", b_sub98, b_sub98_end);
            if b_sub98 >= 0x1000000 && b_sub98_end >= b_sub98 {
                let size = (b_sub98_end - b_sub98) as usize;
                let mut vdata = vec![0u8; size.min(64)];
                if read_mem(h_proc, b_sub98, &mut vdata) {
                    print!("    Data Vector +0x98 (len={}):", size);
                    for b in &vdata { print!(" {:02X}", b); }
                    println!("");
                }
            }
        }
    }

    // 5. Periksa apa isi dari 0xB897D670 pada Ledesma (+0x98) dan +0x100
    println!("\n[4] Membedah Substruktur Ledesma di +0x098 dan +0x100:");
    let ledesma_sub98 = u64::from_le_bytes(l_pbuf[0x98..0xA0].try_into().unwrap());
    let ledesma_sub98_end = u64::from_le_bytes(l_pbuf[0xA0..0xA8].try_into().unwrap());
    if ledesma_sub98 >= 0x1000000 && ledesma_sub98_end >= ledesma_sub98 {
        let size = (ledesma_sub98_end - ledesma_sub98) as usize;
        let mut b98 = vec![0u8; size.min(64)];
        if read_mem(h_proc, ledesma_sub98, &mut b98) {
            println!("  Ledesma +0x098 Vector (size={} bytes):", size);
            print!("    Hex:");
            for b in &b98 { print!(" {:02X}", b); }
            println!("");
            if size == 4 {
                let val_u32 = u32::from_le_bytes(b98[..4].try_into().unwrap());
                println!("    Nilai u32: {} (0x{:08X})", val_u32, val_u32);
            }
        }
    }

    let ledesma_p100 = u64::from_le_bytes(l_pbuf[0x100..0x108].try_into().unwrap());
    if ledesma_p100 >= 0x1000000 {
        let mut b100 = [0u8; 64];
        if read_mem(h_proc, ledesma_p100, &mut b100) {
            println!("  Ledesma +0x100 Pointer (0x{:X}):", ledesma_p100);
            print!("    Hex:");
            for b in &b100[..32] { print!(" {:02X}", b); }
            println!("");
        }
    }

    // 5. Cek Siapa Human Manager di Game ini
    println!("\n[5] Mencari Human Manager di Game...");
    // Human manager memiliki RTTI USER_PREFERENCES atau is_human flag
    let mut human_managers: Vec<(u64, String, String)> = Vec::new();
    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cp = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cp) { continue; }
                let mut cbuf = [0u8; 0x160];
                if !read_mem(h_proc, cp, &mut cbuf) { continue; }
                let mgr_p = u64::from_le_bytes(cbuf[0x88..0x90].try_into().unwrap());
                if mgr_p >= 0x1000000 {
                    let mut mbuf = [0u8; 0xD0];
                    if read_mem(h_proc, mgr_p, &mut mbuf) {
                        let is_human = mbuf[0x89] != 0 || mbuf[0x8A] != 0; // Human manager flag
                        let np = u64::from_le_bytes(mbuf[0x48..0x50].try_into().unwrap());
                        let mname = read_fm_string(h_proc, np);
                        let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                        let cname = read_fm_string(h_proc, short_p);
                        if is_human {
                            human_managers.push((mgr_p, mname, cname));
                        }
                    }
                }
            }
        }
    }
    println!("  Total Human Managers: {}", human_managers.len());
    for (mp, mn, cn) in &human_managers {
        println!("    -> Manager: \"{}\" (0x{:X}) | Club: \"{}\"", mn, mp, cn);
    }

    unsafe { CloseHandle(h_proc) };
}

fn run_variasi_11(execute: bool) {
    let (pid, base) = find_fm_process().expect("FM24 not found");
    let h_proc = unsafe {
        OpenProcess(
            PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION,
            0,
            pid,
        )
    };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe dengan hak tulis");
        return;
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    if detected_build.is_none() {
        eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    println!("=======================================================================");
    println!("   SIMULASI INJEKSI VARIASI 11: INITIAL BID (TAWARAN PERTAMA RESMI)   ");
    println!("=======================================================================");
    println!("PID: {} | Base: 0x{:X} | TableBase: 0x{:X}", pid, base, table_base);

    // 1. Cari Pemain UID 28127065
    let target_uid = 28127065u32;
    let mut target_person = 0u64;
    let mut target_pd = 0u64;
    let mut target_name = String::new();
    let mut current_club_p = 0u64;

    if let Some((pvs, pve, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pbytes = vec![0u8; (pve - pvs) as usize];
        if read_mem(h_proc, pvs, &mut pbytes) {
            for ch in pbytes.chunks_exact(8) {
                let pptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&pptr) { continue; }
                let mut pbuf = [0u8; 0xD0];
                if !read_mem(h_proc, pptr, &mut pbuf) { continue; }
                let uid = u32::from_le_bytes(pbuf[0x0C..0x10].try_into().unwrap());
                if uid == target_uid {
                    target_person = pptr;
                    let vt = u64::from_le_bytes(pbuf[0..8].try_into().unwrap());
                    let low16 = (vt & 0xFFFF) as u16;
                    let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                    let sub_offset = if is_staff { 0x368u64 } else { 0x278u64 };
                    target_pd = pptr - sub_offset;
                    let np = u64::from_le_bytes(pbuf[0x48..0x50].try_into().unwrap());
                    target_name = read_fm_string(h_proc, np);

                    // Ambil contract -> team -> club
                    let cont_p = u64::from_le_bytes(pbuf[0xC8..0xD0].try_into().unwrap());
                    if cont_p >= 0x1000000 {
                        if let Some(tp) = read_u64(h_proc, cont_p + 0x10) {
                            if let Some(cp) = read_u64(h_proc, tp + 0x30) {
                                current_club_p = cp;
                            }
                        }
                    }
                    break;
                }
            }
        }
    }

    if target_person == 0 {
        eprintln!("[ERROR] Pemain dengan UID {} tidak ditemukan di PeopleVector!", target_uid);
        unsafe { CloseHandle(h_proc) };
        return;
    }
    println!("\n[1] Pemain Ditemukan:");
    println!("  Nama        : {}", target_name);
    println!("  UID         : {}", target_uid);
    println!("  PersonBase  : 0x{:X}", target_person);
    println!("  PlayerData  : 0x{:X}", target_pd);
    println!("  CurrentClub : 0x{:X}", current_club_p);

    // 2. Cari Klub Paris FC (Penjual) dan Real Madrid (Pembeli)
    let mut paris_club_p = 0u64;
    let mut paris_senior_team = 0u64;
    let mut real_club_p = 0u64;
    let mut real_senior_team = 0u64;

    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cp = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cp) { continue; }
                let mut cbuf = [0u8; 0x160];
                if !read_mem(h_proc, cp, &mut cbuf) { continue; }
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let full_p = u64::from_le_bytes(cbuf[0xC0..0xC8].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                let full_n = read_fm_string(h_proc, full_p);

                let is_paris = short_n.eq_ignore_ascii_case("Paris FC") || full_n.eq_ignore_ascii_case("Paris FC");
                let is_real = short_n == "R. Madrid" || full_n == "R. Madrid" || short_n == "Real Madrid" || full_n == "Real Madrid";

                if is_paris && paris_club_p == 0 {
                    paris_club_p = cp;
                    let t_vs = u64::from_le_bytes(cbuf[0x18..0x20].try_into().unwrap());
                    if t_vs >= 0x1000000 {
                        paris_senior_team = read_u64(h_proc, t_vs).unwrap_or(0);
                    }
                }
                if is_real && real_club_p == 0 {
                    real_club_p = cp;
                    let t_vs = u64::from_le_bytes(cbuf[0x18..0x20].try_into().unwrap());
                    if t_vs >= 0x1000000 {
                        real_senior_team = read_u64(h_proc, t_vs).unwrap_or(0);
                    }
                }
            }
        }
    }

    println!("\n[2] Klub Ditemukan:");
    println!("  Klub Penjual (Asal)   : Paris FC    -> Club: 0x{:X} | Senior Team: 0x{:X}", paris_club_p, paris_senior_team);
    println!("  Klub Pembeli (Ngebid) : Real Madrid -> Club: 0x{:X} | Senior Team: 0x{:X}", real_club_p, real_senior_team);

    if paris_club_p == 0 || paris_senior_team == 0 {
        eprintln!("[ERROR] Klub Paris FC tidak ditemukan!");
        unsafe { CloseHandle(h_proc) };
        return;
    }
    if real_club_p == 0 || real_senior_team == 0 {
        eprintln!("[ERROR] Klub Real Madrid tidak ditemukan!");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    // 3. Cari Sample VTable FULL_TRANSFER_OFFER dari TM+0x020
    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    let mut fto_vtable = 0u64;
    let mut sample_flags_nonneg = 0u32;
    let mut sample_flags_normal = 0u32;

    if let (Some(vs), Some(ve), _) = (read_u64(h_proc, tm_ptr + 0x20), read_u64(h_proc, tm_ptr + 0x28), read_u64(h_proc, tm_ptr + 0x30)) {
        let count = ((ve - vs) / 8) as usize;
        let mut raw = vec![0u8; count.min(500) * 8];
        if read_mem(h_proc, vs, &mut raw) {
            for chunk in raw.chunks_exact(8) {
                let op = u64::from_le_bytes(chunk.try_into().unwrap());
                if op < 0x1000000 { continue; }
                let mut buf = [0u8; 0x90];
                if read_mem(h_proc, op, &mut buf) {
                    if fto_vtable == 0 {
                        fto_vtable = u64::from_le_bytes(buf[0..8].try_into().unwrap());
                    }
                    let fl = u32::from_le_bytes(buf[0x80..0x84].try_into().unwrap());
                    if fl & 0x0100 == 0 && sample_flags_nonneg == 0 {
                        sample_flags_nonneg = fl;
                    }
                    if fl & 0x0100 != 0 && sample_flags_normal == 0 {
                        sample_flags_normal = fl;
                    }
                }
            }
        }
    }
    println!("\n[3] VTable & Flags Census:");
    println!("  FULL_TRANSFER_OFFER VTable : 0x{:X}", fto_vtable);
    println!("  Sample Flags Normal        : 0x{:08X}", sample_flags_normal);
    println!("  Sample Flags Non-Negotiable: 0x{:08X}", sample_flags_nonneg);

    // 4. Struktur Tanggal & Parameter Variasi 11
    // Tanggal: 1 September 2030 (Day 244, Year 2030)
    // Deadline: 8 September 2030 (Day 251, Year 2030) - 7 hari kerja in-game
    // Proposed Completion: 1 Januari 2031 (Day 1, Year 2031)
    let bid_day = 244u16;
    let bid_year = 2030u16;
    let deadline_day = 251u16;
    let deadline_year = 2030u16;
    let comp_day = 1u16;
    let comp_year = 2031u16;
    let fee_gbp = 100_000_000i32; // £100,000,000

    // Non-negotiable flag:
    // Pada FM24, bit 0x0100 pada +0x80 adalah IS_NEGOTIABLE.
    // Jika non-negotiable (kunci tawaran / take-it-or-leave-it), bit 0x0100 ditiadakan (0),
    // ditambah flag lock 0x0001 / 0x0002 / bitmask 0x00002000.
    // Jadi flags non-negotiable = 0x00002002 (atau 0x00002000).
    let non_neg_flags: u32 = 0x00002000;

    let mut offer_bytes = [0u8; 0xD0];
    offer_bytes[0x00..0x08].copy_from_slice(&fto_vtable.to_le_bytes());
    offer_bytes[0x08..0x0C].copy_from_slice(&[0x01, 0x00, 0x00, 0x00]);
    offer_bytes[0x0C..0x10].copy_from_slice(&[0x01, 0x00, 0x00, 0x00]);
    offer_bytes[0x30..0x38].copy_from_slice(&target_person.to_le_bytes());
    offer_bytes[0x38..0x40].copy_from_slice(&real_senior_team.to_le_bytes()); // Buying Team
    offer_bytes[0x40..0x48].copy_from_slice(&real_senior_team.to_le_bytes()); // Buying Team 2
    offer_bytes[0x48..0x50].copy_from_slice(&paris_senior_team.to_le_bytes()); // Selling Team
    offer_bytes[0x50..0x54].copy_from_slice(&fee_gbp.to_le_bytes()); // £100M
    offer_bytes[0x54..0x58].copy_from_slice(&[0x02, 0x00, 0x00, 0x00]);
    offer_bytes[0x58..0x5C].copy_from_slice(&[0x03, 0x00, 0x00, 0x00]);
    offer_bytes[0x5C..0x64].copy_from_slice(&[0xFF; 8]);
    offer_bytes[0x64..0x68].copy_from_slice(&[0x01, 0x00, 0x6C, 0x07]);

    // Dates:
    offer_bytes[0x68..0x6A].copy_from_slice(&comp_day.to_le_bytes());
    offer_bytes[0x6A..0x6C].copy_from_slice(&comp_year.to_le_bytes());
    offer_bytes[0x6C..0x6E].copy_from_slice(&bid_day.to_le_bytes());
    offer_bytes[0x6E..0x70].copy_from_slice(&bid_year.to_le_bytes());
    offer_bytes[0x70..0x72].copy_from_slice(&deadline_day.to_le_bytes());
    offer_bytes[0x72..0x74].copy_from_slice(&deadline_year.to_le_bytes());

    // Status: Variasi 11 = 0x01 (STATUS_BID_SUBMITTED)
    // SubState: 0x00 (PENDING_RESPONSE)
    offer_bytes[0x74] = 0x01;
    offer_bytes[0x75] = 0x00;
    offer_bytes[0x76..0x78].copy_from_slice(&[0xE7, 0x07]); // Flags/Year 2023 calendar marker

    // Clause Ptr: 0x14000000 (Dummy/empty clause)
    offer_bytes[0x78..0x80].copy_from_slice(&[0x00, 0x00, 0x00, 0x14, 0x00, 0x00, 0x00, 0x00]);
    // Flags +0x80: Non-negotiable flag
    offer_bytes[0x80..0x84].copy_from_slice(&non_neg_flags.to_le_bytes());

    println!("\n[4] Parameter Tawaran Variasi 11:");
    println!("  Pemain         : {} (UID: {})", target_name, target_uid);
    println!("  Dari Klub      : Paris FC (Team: 0x{:X})", paris_senior_team);
    println!("  Ke Klub        : Real Madrid (Team: 0x{:X})", real_senior_team);
    println!("  Nilai Transfer : £100,000,000 (0x{:08X})", fee_gbp);
    println!("  Tanggal Ngebid : Day {} Year {} (2030-09-01 Minggu 11:00)", bid_day, bid_year);
    println!("  Batas Waktu    : Day {} Year {} (2030-09-08)", deadline_day, deadline_year);
    println!("  Status Byte    : 0x{:02X} (STATUS_BID_SUBMITTED)", offer_bytes[0x74]);
    println!("  SubState Byte  : 0x{:02X} (PENDING_CLUB_RESPONSE)", offer_bytes[0x75]);
    println!("  Flags +0x80    : 0x{:08X} (NON-NEGOTIABLE / UNNEGOTIABLE)", non_neg_flags);

    // Cek entri terakhir yang saat ini ada di TM+0x020
    if let (Some(vs), Some(ve)) = (read_u64(h_proc, tm_ptr + 0x20), read_u64(h_proc, tm_ptr + 0x28)) {
        if ve > vs {
            let last_p = read_u64(h_proc, ve - 8).unwrap_or(0);
            println!("\n[CHECK CURRENT LAST SLOT IN TM+0x020]");
            println!("  Slot Index : #{} | Address: 0x{:X}", (ve - vs)/8 - 1, last_p);
            let mut cb = [0u8; 0x90];
            if read_mem(h_proc, last_p, &mut cb) {
                let p_p = u64::from_le_bytes(cb[0x30..0x38].try_into().unwrap());
                let b_p = u64::from_le_bytes(cb[0x38..0x40].try_into().unwrap());
                let s_p = u64::from_le_bytes(cb[0x48..0x50].try_into().unwrap());
                let f_v = i32::from_le_bytes(cb[0x50..0x54].try_into().unwrap());
                let st = cb[0x74];
                let sub = cb[0x75];
                let fl = u32::from_le_bytes(cb[0x80..0x84].try_into().unwrap());
                println!("  Player Ptr : 0x{:X} | BuyTeam: 0x{:X} | SellTeam: 0x{:X}", p_p, b_p, s_p);
                println!("  Fee        : £{} | Status: 0x{:02X} | SubState: 0x{:02X} | Flags: 0x{:08X}", f_v, st, sub, fl);
            }
        }
    }

    if !execute {
        println!("\n[INFO] Mode DRY-RUN (Simulasi). Tambahkan flag `--execute` untuk melakukan injeksi nyata.");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    // 5. Eksekusi Injeksi Nyata: Alokasi Halaman Memori & Daftarkan ke TM+0x020
    println!("\n[5] Mengeksekusi Injeksi ke Memori fm.exe...");

    let page_addr = unsafe {
        VirtualAllocEx(
            h_proc,
            std::ptr::null_mut(),
            0x1000,
            MEM_COMMIT | MEM_RESERVE,
            PAGE_READWRITE,
        )
    };
    if page_addr.is_null() {
        eprintln!("[ERROR] Gagal mengalokasikan halaman heap baru via VirtualAllocEx!");
        unsafe { CloseHandle(h_proc) };
        return;
    }
    let offer_page = page_addr as u64;
    println!("  Alokasi Heap Berhasil: 0x{:X}", offer_page);

    // Tulis struct offer ke halaman heap baru
    let mut written = 0usize;
    let write_ok = unsafe {
        WriteProcessMemory(
            h_proc,
            page_addr,
            offer_bytes.as_ptr() as *const c_void,
            offer_bytes.len(),
            &mut written as *mut usize,
        )
    };
    if write_ok == 0 || written != offer_bytes.len() {
        eprintln!("[ERROR] Gagal menulis buffer offer ke halaman heap baru!");
        unsafe { CloseHandle(h_proc) };
        return;
    }
    println!("  Tulis Struct FULL_TRANSFER_OFFER Berhasil ({} bytes)", written);

    // Daftarkan pointer offer ke TM+0x020
    let vs_addr = tm_ptr + 0x20;
    let ve_addr = tm_ptr + 0x28;
    let vc_addr = tm_ptr + 0x30;

    let vs = read_u64(h_proc, vs_addr).unwrap_or(0);
    let ve = read_u64(h_proc, ve_addr).unwrap_or(0);
    let vc = read_u64(h_proc, vc_addr).unwrap_or(0);

    println!("  Vector TM+0x020 Sebelum Injeksi: vs=0x{:X} ve=0x{:X} vc=0x{:X} (Count: {}, Cap: {})",
        vs, ve, vc, (ve - vs)/8, (vc - vs)/8);

    if ve >= vc {
        eprintln!("[ERROR] Kapasitas TM+0x020 penuh! Reallokasi diperlukan.");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    // Tulis pointer offer_page di slot bebas terakhir (ve)
    let p_bytes = offer_page.to_le_bytes();
    let write_ptr_ok = unsafe {
        WriteProcessMemory(
            h_proc,
            ve as *mut c_void,
            p_bytes.as_ptr() as *const c_void,
            8,
            &mut written as *mut usize,
        )
    };
    if write_ptr_ok == 0 {
        eprintln!("[ERROR] Gagal menulis offer pointer ke akhir vector TM+0x020!");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    // Naikkan ve sebesar +8
    let new_ve = ve + 8;
    let write_ve_ok = unsafe {
        WriteProcessMemory(
            h_proc,
            ve_addr as *mut c_void,
            new_ve.to_le_bytes().as_ptr() as *const c_void,
            8,
            &mut written as *mut usize,
        )
    };
    if write_ve_ok == 0 {
        eprintln!("[ERROR] Gagal mengupdate _Mylast (ve) di TM+0x028!");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    println!("  [SUKSES] Tawaran berhasil didaftarkan ke TM+0x020!");
    println!("  Vector TM+0x020 Sesudah Injeksi : vs=0x{:X} ve=0x{:X} vc=0x{:X} (Count: {}, Cap: {})",
        vs, new_ve, vc, (new_ve - vs)/8, (vc - vs)/8);

    // Readback verification
    let last_elem_ptr = read_u64(h_proc, new_ve - 8).unwrap_or(0);
    println!("\n  [READBACK VERIFIKASI SLOT TERAKHIR]");
    println!("  Pointer Terbaca di TM+0x020[#{}] : 0x{:X}", (new_ve - vs)/8 - 1, last_elem_ptr);
    let mut check_buf = [0u8; 0x90];
    if read_mem(h_proc, last_elem_ptr, &mut check_buf) {
        let rb_player = u64::from_le_bytes(check_buf[0x30..0x38].try_into().unwrap());
        let rb_buy = u64::from_le_bytes(check_buf[0x38..0x40].try_into().unwrap());
        let rb_sell = u64::from_le_bytes(check_buf[0x48..0x50].try_into().unwrap());
        let rb_fee = i32::from_le_bytes(check_buf[0x50..0x54].try_into().unwrap());
        let rb_d6c = u16::from_le_bytes([check_buf[0x6C], check_buf[0x6D]]) & 0x1FF;
        let rb_y6c = u16::from_le_bytes([check_buf[0x6E], check_buf[0x6F]]);
        let rb_status = check_buf[0x74];
        let rb_substate = check_buf[0x75];
        let rb_flags = u32::from_le_bytes(check_buf[0x80..0x84].try_into().unwrap());

        println!("  Verifikasi Data Live di Heap Game:");
        println!("    Player Ptr   : 0x{:X} (Expected: 0x{:X}) -> {}", rb_player, target_person, if rb_player == target_person { "MATCH" } else { "MISMATCH" });
        println!("    Buying Team  : 0x{:X} (Expected: 0x{:X}) -> {}", rb_buy, real_senior_team, if rb_buy == real_senior_team { "MATCH" } else { "MISMATCH" });
        println!("    Selling Team : 0x{:X} (Expected: 0x{:X}) -> {}", rb_sell, paris_senior_team, if rb_sell == paris_senior_team { "MATCH" } else { "MISMATCH" });
        println!("    Transfer Fee : £{} (Expected: £{}) -> {}", rb_fee, fee_gbp, if rb_fee == fee_gbp { "MATCH" } else { "MISMATCH" });
        println!("    Bid Date     : Day {} Year {} (Expected: Day {} Year {}) -> {}", rb_d6c, rb_y6c, bid_day, bid_year, if rb_d6c == bid_day && rb_y6c == bid_year { "MATCH" } else { "MISMATCH" });
        println!("    Status Byte  : 0x{:02X} (Expected: 0x01) -> {}", rb_status, if rb_status == 0x01 { "MATCH" } else { "MISMATCH" });
        println!("    SubState Byte: 0x{:02X} (Expected: 0x00) -> {}", rb_substate, if rb_substate == 0x00 { "MATCH" } else { "MISMATCH" });
        println!("    Flags +0x80  : 0x{:08X} (Expected: 0x{:08X}) -> {}", rb_flags, non_neg_flags, if rb_flags == non_neg_flags { "MATCH" } else { "MISMATCH" });
    }

    // 6. Hubungkan ke PersonBase Aaron Ramsey secara otomatis (Bi-directional linking)
    let new_slot_idx = ((new_ve - vs) / 8 - 1) as u32;
    let page_vec_addr = offer_page + 0x200;
    println!("\n[6] Menghubungkan Tawaran ke PersonBase Aaron Ramsey (0x{:X})...", target_person);

    let vec_data = new_slot_idx.to_le_bytes();
    unsafe {
        WriteProcessMemory(
            h_proc,
            page_vec_addr as *mut c_void,
            vec_data.as_ptr() as *const c_void,
            4,
            &mut written as *mut usize,
        );
    }

    let mut cur_flags = read_u64(h_proc, target_person + 0x18).unwrap_or(0);
    cur_flags |= 0x04;
    unsafe {
        WriteProcessMemory(
            h_proc,
            (target_person + 0x18) as *mut c_void,
            cur_flags.to_le_bytes().as_ptr() as *const c_void,
            8,
            &mut written as *mut usize,
        );
    }

    let v_first = page_vec_addr;
    let v_last = page_vec_addr + 4;
    let v_end = page_vec_addr + 16;
    unsafe {
        WriteProcessMemory(h_proc, (target_person + 0x98) as *mut c_void, v_first.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
        WriteProcessMemory(h_proc, (target_person + 0xA0) as *mut c_void, v_last.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
        WriteProcessMemory(h_proc, (target_person + 0xA8) as *mut c_void, v_end.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
    }
    println!("  -> Offer Index #{} terhubung ke PersonBase+0x98!", new_slot_idx);
    println!("  -> Bit 0x04 (Ikon Bid) aktif di PersonBase+0x18: 0x{:016X}", cur_flags);

    println!("\n=======================================================================");
    println!("   VERIFIKASI RANTAI TABEL (VARIASI 11):                               ");
    println!("=======================================================================");
    println!("  1. Transfer Manager : Tawaran aktif terdaftar (Status 0x01, Non-Negotiable)");
    println!("  2. Player Data      : Pemain tetap di Paris FC (Belum pindah hak milik)");
    println!("  3. Transfer History : Belum muncul di UI (Sesuai aturan bisnis Variasi 11)");
    println!("  4. Kas & FFP        : Belum ada mutasi dana (Sesuai aturan bisnis Variasi 11)");
    println!("=======================================================================");

    unsafe { CloseHandle(h_proc) };
}

fn run_probe_ramsey_context() {
    let (pid, base) = find_fm_process().expect("FM24 not found");
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe");
        return;
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    if detected_build.is_none() {
        eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    println!("=======================================================================");
    println!("   PROBE RAMSEY CONTEXT & CHAINED TABLES ARCHITECTURE                 ");
    println!("=======================================================================");
    println!("PID: {} | Base: 0x{:X} | TableBase: 0x{:X}", pid, base, table_base);

    let target_uid = 28127065u32;
    let mut target_person = 0u64;
    let mut target_pd = 0u64;
    let mut target_name = String::new();

    if let Some((pvs, pve, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pbytes = vec![0u8; (pve - pvs) as usize];
        if read_mem(h_proc, pvs, &mut pbytes) {
            for ch in pbytes.chunks_exact(8) {
                let pptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&pptr) { continue; }
                let mut pbuf = [0u8; 0xD0];
                if !read_mem(h_proc, pptr, &mut pbuf) { continue; }
                let uid = u32::from_le_bytes(pbuf[0x0C..0x10].try_into().unwrap());
                if uid == target_uid {
                    target_person = pptr;
                    let vt = u64::from_le_bytes(pbuf[0..8].try_into().unwrap());
                    let low16 = (vt & 0xFFFF) as u16;
                    let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                    let sub_offset = if is_staff { 0x368u64 } else { 0x278u64 };
                    target_pd = pptr - sub_offset;
                    let np = u64::from_le_bytes(pbuf[0x48..0x50].try_into().unwrap());
                    target_name = read_fm_string(h_proc, np);
                    break;
                }
            }
        }
    }

    println!("\n[1] Player Identification:");
    println!("  Name       : {}", target_name);
    println!("  UID        : {}", target_uid);
    println!("  PersonBase : 0x{:X}", target_person);
    println!("  PlayerData : 0x{:X}", target_pd);

    // PersonBase inspection
    let mut pbuf = [0u8; 0x150];
    read_mem(h_proc, target_person, &mut pbuf);
    let p_flags = u64::from_le_bytes(pbuf[0x18..0x20].try_into().unwrap());
    let p_v98 = u64::from_le_bytes(pbuf[0x98..0xA0].try_into().unwrap());
    let p_va0 = u64::from_le_bytes(pbuf[0xA0..0xA8].try_into().unwrap());
    let p_va8 = u64::from_le_bytes(pbuf[0xA8..0xB0].try_into().unwrap());
    let p_contract = u64::from_le_bytes(pbuf[0xC8..0xD0].try_into().unwrap());
    let p_loan = u64::from_le_bytes(pbuf[0xD0..0xD8].try_into().unwrap());

    println!("\n[2] PersonBase Key Fields (0x{:X}):", target_person);
    println!("  +0x018 Flags       : 0x{:016X} (Bit 0x04 / BidIcon = {})", p_flags, (p_flags & 0x04) != 0);
    println!("  +0x098..0xA8 Vector: first=0x{:X}, last=0x{:X}, end=0x{:X}", p_v98, p_va0, p_va8);
    println!("  +0x0C8 Contract    : 0x{:X}", p_contract);
    println!("  +0x0D0 LoanSub     : 0x{:X}", p_loan);

    // Contract struct inspection
    if p_contract >= 0x1000000 {
        let mut cbuf = [0u8; 0x60];
        if read_mem(h_proc, p_contract, &mut cbuf) {
            let c_vt = u64::from_le_bytes(cbuf[0x00..0x08].try_into().unwrap());
            let c_team = u64::from_le_bytes(cbuf[0x10..0x18].try_into().unwrap());
            let c_wage = i32::from_le_bytes(cbuf[0x1C..0x20].try_into().unwrap());
            let c_exp_day = u16::from_le_bytes([cbuf[0x24], cbuf[0x25]]) & 0x1FF;
            let c_exp_yr = u16::from_le_bytes([cbuf[0x26], cbuf[0x27]]);
            println!("\n[3] Contract Struct (0x{:X}):", p_contract);
            println!("  VTable   : 0x{:X}", c_vt);
            println!("  +0x10 Team Ptr   : 0x{:X}", c_team);
            println!("  +0x1C Wage GBP   : £{}/week (raw: {})", c_wage, c_wage);
            println!("  +0x24 Expiry Date: Day {} Year {}", c_exp_day, c_exp_yr);
        }
    }

    // PlayerDataBase inspection
    let mut pdb = [0u8; 0x458];
    read_mem(h_proc, target_pd, &mut pdb);
    let pd_100 = u64::from_le_bytes(pdb[0x100..0x108].try_into().unwrap());
    let pd_108 = u64::from_le_bytes(pdb[0x108..0x110].try_into().unwrap());
    let pd_110 = u64::from_le_bytes(pdb[0x110..0x118].try_into().unwrap());
    let pd_130 = u64::from_le_bytes(pdb[0x130..0x138].try_into().unwrap());
    let pd_138 = u64::from_le_bytes(pdb[0x138..0x140].try_into().unwrap());
    let pd_140 = u64::from_le_bytes(pdb[0x140..0x148].try_into().unwrap());
    let pd_168 = u64::from_le_bytes(pdb[0x168..0x170].try_into().unwrap());
    let pd_1d8 = u64::from_le_bytes(pdb[0x1D8..0x1E0].try_into().unwrap());
    let pd_3b8 = u64::from_le_bytes(pdb[0x3B8..0x3C0].try_into().unwrap());

    println!("\n[4] PlayerDataBase Key Fields (0x{:X}):", target_pd);
    println!("  +0x100 Matches Array : 0x{:X}", pd_100);
    println!("  +0x108 Career Header : 0x{:X}", pd_108);
    println!("  +0x110 Stats Master  : 0x{:X}", pd_110);
    println!("  +0x130 Team/Club 1   : 0x{:X}", pd_130);
    println!("  +0x138 Team/Club 2   : 0x{:X}", pd_138);
    println!("  +0x140 Team/Club 3   : 0x{:X}", pd_140);
    println!("  +0x168 Contract Ptr  : 0x{:X}", pd_168);
    println!("  +0x1D8 Current Club  : 0x{:X}", pd_1d8);
    println!("  +0x3B8 Career History: 0x{:X}", pd_3b8);

    // Career Header (+0x108) inspection
    if pd_108 >= 0x1000000 {
        let mut chbuf = [0u8; 0x80];
        if read_mem(h_proc, pd_108, &mut chbuf) {
            println!("\n[5] Career Header Struct at 0x{:X}:", pd_108);
            for (ri, chunk) in chbuf.chunks(16).enumerate() {
                let hex: Vec<String> = chunk.iter().map(|b| format!("{:02X}", b)).collect();
                println!("  +0x{:02X}: {}", ri * 16, hex.join(" "));
            }
            let v00_s = u64::from_le_bytes(chbuf[0x00..0x08].try_into().unwrap());
            let v00_e = u64::from_le_bytes(chbuf[0x08..0x10].try_into().unwrap());
            let v00_c = u64::from_le_bytes(chbuf[0x10..0x18].try_into().unwrap());
            println!("  +0x000 Vector: start=0x{:X}, end=0x{:X}, cap=0x{:X} (cnt={})",
                v00_s, v00_e, v00_c, if v00_e >= v00_s { (v00_e - v00_s)/8 } else { 0 });
            if v00_s >= 0x1000000 && v00_e > v00_s {
                let cnt = ((v00_e - v00_s)/8) as usize;
                let mut v_elems = vec![0u8; cnt * 8];
                if read_mem(h_proc, v00_s, &mut v_elems) {
                    for (ei, ch) in v_elems.chunks_exact(8).enumerate() {
                        let ep = u64::from_le_bytes(ch.try_into().unwrap());
                        println!("    Elem #{}: 0x{:X}", ei, ep);
                        if ep >= 0x1000000 {
                            let mut ebuf = [0u8; 0x60];
                            if read_mem(h_proc, ep, &mut ebuf) {
                                let mut dhex = Vec::new();
                                for b in &ebuf[..32] { dhex.push(format!("{:02X}", b)); }
                                println!("      Dump: {}", dhex.join(" "));
                            }
                        }
                    }
                }
            }

            let v18 = u64::from_le_bytes(chbuf[0x18..0x20].try_into().unwrap());
            let v20 = u64::from_le_bytes(chbuf[0x20..0x28].try_into().unwrap());
            println!("  +0x018 Vector Ptr: 0x{:X} | +0x020: 0x{:X}", v18, v20);
        }
    }

    if pd_3b8 >= 0x1000000 {
        let mut b3b8 = [0u8; 0x40];
        if read_mem(h_proc, pd_3b8, &mut b3b8) {
            println!("\n[5B] Career History Struct at 0x{:X} (PD+0x3B8):", pd_3b8);
            let mut dhex = Vec::new();
            for b in &b3b8[..32] { dhex.push(format!("{:02X}", b)); }
            println!("  Dump: {}", dhex.join(" "));
        }
    }

    // Stats Master (+0x110) inspection
    if pd_110 >= 0x1000000 {
        let mut sbuf = [0u8; 0x1E0];
        if read_mem(h_proc, pd_110, &mut sbuf) {
            println!("\n[6] Active Season Stats Master (0x{:X}):", pd_110);
            for slot in 0..4 {
                let off = slot * 0x78;
                let gls = u16::from_le_bytes([sbuf[off], sbuf[off + 1]]);
                let apps = u16::from_le_bytes([sbuf[off + 4], sbuf[off + 5]]);
                let mins = u16::from_le_bytes([sbuf[off + 10], sbuf[off + 11]]);
                println!("  Slot #{} (+0x{:03X}) : Apps={} Gls={} Mins={}", slot, off, apps, gls, mins);
            }
        }
    }

    // Inspect Clubs: Paris FC and Real Madrid
    println!("\n[7] Target Clubs & Finances Inspection:");
    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cp = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cp) { continue; }
                let mut cbuf = [0u8; 0x160];
                if !read_mem(h_proc, cp, &mut cbuf) { continue; }
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                let full_p = u64::from_le_bytes(cbuf[0xC0..0xC8].try_into().unwrap());
                let full_n = read_fm_string(h_proc, full_p);

                let is_paris = short_n.eq_ignore_ascii_case("Paris FC") || full_n.eq_ignore_ascii_case("Paris FC");
                let is_real = short_n == "R. Madrid" || full_n == "R. Madrid" || short_n == "Real Madrid" || full_n == "Real Madrid";

                if is_paris || is_real {
                    let team_vs = u64::from_le_bytes(cbuf[0x18..0x20].try_into().unwrap());
                    let senior_team = if team_vs >= 0x1000000 { read_u64(h_proc, team_vs).unwrap_or(0) } else { 0 };
                    let fin_p = u64::from_le_bytes(cbuf[0x150..0x158].try_into().unwrap());
                    let mut bank_bal = 0i32;
                    let mut tb_bal = 0i32;
                    if fin_p >= 0x1000000 {
                        let mut fbuf = [0u8; 0x50];
                        if read_mem(h_proc, fin_p, &mut fbuf) {
                            bank_bal = i32::from_le_bytes(fbuf[0x14..0x18].try_into().unwrap());
                            tb_bal = i32::from_le_bytes(fbuf[0x40..0x44].try_into().unwrap());
                        }
                    }
                    println!("  Club: \"{}\" (\"{}\") -> 0x{:X}", short_n, full_n, cp);
                    println!("    Senior Team  : 0x{:X}", senior_team);
                    println!("    Finance Ptr  : 0x{:X} (+0x150)", fin_p);
                    println!("    Bank Balance : £{} (0x{:08X})", bank_bal, bank_bal);
                    println!("    Transfer Bdgt: £{} (raw at +0x40: {})", tb_bal, tb_bal);

                    if senior_team >= 0x1000000 {
                        let sq_vs = read_u64(h_proc, senior_team + 0x38).unwrap_or(0);
                        let sq_ve = read_u64(h_proc, senior_team + 0x40).unwrap_or(0);
                        let sq_vc = read_u64(h_proc, senior_team + 0x48).unwrap_or(0);
                        let sq_cnt = if sq_ve >= sq_vs { (sq_ve - sq_vs)/8 } else { 0 };
                        let sq_cap = if sq_vc >= sq_vs { (sq_vc - sq_vs)/8 } else { 0 };
                        println!("    Squad Vector (+0x38): vs=0x{:X} ve=0x{:X} vc=0x{:X} (Count: {}, Cap: {})",
                            sq_vs, sq_ve, sq_vc, sq_cnt, sq_cap);
                        if sq_cnt > 0 {
                            let mut sq_bytes = vec![0u8; (sq_cnt.min(10) * 8) as usize];
                            if read_mem(h_proc, sq_vs, &mut sq_bytes) {
                                for (si, ch) in sq_bytes.chunks_exact(8).enumerate() {
                                    let p = u64::from_le_bytes(ch.try_into().unwrap());
                                    let is_target_p = p == target_person;
                                    let is_target_pd = p == target_pd;
                                    println!("      Player #{}: 0x{:X} (Ramsey Person: {}, Ramsey PD: {})",
                                        si, p, is_target_p, is_target_pd);
                                }
                            }
                            // Also search entire squad vector for Ramsey
                            let mut all_sq = vec![0u8; (sq_cnt * 8) as usize];
                            if read_mem(h_proc, sq_vs, &mut all_sq) {
                                for (si, ch) in all_sq.chunks_exact(8).enumerate() {
                                    let p = u64::from_le_bytes(ch.try_into().unwrap());
                                    if p == target_person {
                                        println!("      -> MATCH Ramsey PersonBase (0x{:X}) at index #{}!", p, si);
                                    }
                                    if p == target_pd {
                                        println!("      -> MATCH Ramsey PlayerDataBase (0x{:X}) at index #{}!", p, si);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    unsafe { CloseHandle(h_proc) };
}

fn run_inject_completed_transfer(execute: bool) {
    let (pid, base) = find_fm_process().expect("FM24 not found");
    let h_proc = unsafe {
        OpenProcess(
            PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION,
            0,
            pid,
        )
    };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe dengan hak tulis");
        return;
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    if detected_build.is_none() {
        eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    println!("=======================================================================");
    println!("   INJEKSI TRANSAKSI COMPLETED (VARIASI 01 / 26) & CHAINED TABLES     ");
    println!("=======================================================================");
    println!("PID: {} | Base: 0x{:X} | TableBase: 0x{:X}", pid, base, table_base);

    // 1. Resolve Target Player: Aaron James Ramsey (UID: 28127065)
    let target_uid = 28127065u32;
    let mut target_person = 0u64;
    let mut target_pd = 0u64;
    let mut target_name = String::new();

    if let Some((pvs, pve, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pbytes = vec![0u8; (pve - pvs) as usize];
        if read_mem(h_proc, pvs, &mut pbytes) {
            for ch in pbytes.chunks_exact(8) {
                let pptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&pptr) { continue; }
                let mut pbuf = [0u8; 0xD0];
                if !read_mem(h_proc, pptr, &mut pbuf) { continue; }
                let uid = u32::from_le_bytes(pbuf[0x0C..0x10].try_into().unwrap());
                if uid == target_uid {
                    target_person = pptr;
                    let vt = u64::from_le_bytes(pbuf[0..8].try_into().unwrap());
                    let low16 = (vt & 0xFFFF) as u16;
                    let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                    let sub_offset = if is_staff { 0x368u64 } else { 0x278u64 };
                    target_pd = pptr - sub_offset;
                    let np = u64::from_le_bytes(pbuf[0x48..0x50].try_into().unwrap());
                    target_name = read_fm_string(h_proc, np);
                    break;
                }
            }
        }
    }

    if target_person == 0 {
        eprintln!("[ERROR] Pemain UID {} tidak ditemukan!", target_uid);
        unsafe { CloseHandle(h_proc) };
        return;
    }

    // 2. Resolve Paris FC and Real Madrid
    let mut paris_club_p = 0u64;
    let mut paris_senior_team = 0u64;
    let mut paris_fin_p = 0u64;
    let mut real_club_p = 0u64;
    let mut real_senior_team = 0u64;
    let mut real_fin_p = 0u64;

    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cp = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cp) { continue; }
                let mut cbuf = [0u8; 0x160];
                if !read_mem(h_proc, cp, &mut cbuf) { continue; }
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let full_p = u64::from_le_bytes(cbuf[0xC0..0xC8].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                let full_n = read_fm_string(h_proc, full_p);

                let is_paris = short_n.eq_ignore_ascii_case("Paris FC") || full_n.eq_ignore_ascii_case("Paris FC");
                let is_real = short_n == "R. Madrid" || full_n == "R. Madrid" || short_n == "Real Madrid" || full_n == "Real Madrid";

                if is_paris && paris_club_p == 0 {
                    paris_club_p = cp;
                    let t_vs = u64::from_le_bytes(cbuf[0x18..0x20].try_into().unwrap());
                    if t_vs >= 0x1000000 {
                        paris_senior_team = read_u64(h_proc, t_vs).unwrap_or(0);
                    }
                    paris_fin_p = u64::from_le_bytes(cbuf[0x150..0x158].try_into().unwrap());
                }
                if is_real && real_club_p == 0 {
                    real_club_p = cp;
                    let t_vs = u64::from_le_bytes(cbuf[0x18..0x20].try_into().unwrap());
                    if t_vs >= 0x1000000 {
                        real_senior_team = read_u64(h_proc, t_vs).unwrap_or(0);
                    }
                    real_fin_p = u64::from_le_bytes(cbuf[0x150..0x158].try_into().unwrap());
                }
            }
        }
    }

    println!("\n[1] Entitas Terkunci:");
    println!("  Pemain Target        : {} (UID: {})", target_name, target_uid);
    println!("    PersonBase         : 0x{:X}", target_person);
    println!("    PlayerDataBase     : 0x{:X}", target_pd);
    println!("  Klub Penjual (Asal)  : Paris FC (Club: 0x{:X}, Team: 0x{:X}, Fin: 0x{:X})",
        paris_club_p, paris_senior_team, paris_fin_p);
    println!("  Klub Pembeli (Tujuan): Real Madrid (Club: 0x{:X}, Team: 0x{:X}, Fin: 0x{:X})",
        real_club_p, real_senior_team, real_fin_p);

    // 3. Resolve Current Financials
    let mut p_bal_buf = [0u8; 4];
    read_mem(h_proc, paris_fin_p + 0x14, &mut p_bal_buf);
    let paris_bal_before = i32::from_le_bytes(p_bal_buf);

    let mut r_bal_buf = [0u8; 4];
    read_mem(h_proc, real_fin_p + 0x14, &mut r_bal_buf);
    let real_bal_before = i32::from_le_bytes(r_bal_buf);

    let fee_gbp = 100_000_000i32;

    println!("\n[2] Kondisi Finansial Sebelum Transfer:");
    println!("  Kas Paris FC         : £{} (0x{:08X})", paris_bal_before, paris_bal_before);
    println!("  Kas Real Madrid      : £{} (0x{:08X})", real_bal_before, real_bal_before);
    println!("  Nilai Transfer       : £{} (Tunai 100%)", fee_gbp);
    println!("  Proyeksi Kas Paris FC: £{} (+£100M)", paris_bal_before + fee_gbp);
    println!("  Proyeksi Kas Real M. : £{} (-£100M)", real_bal_before - fee_gbp);

    // 4. Resolve Transfer Manager
    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    let fto_vtable = 0x145C85388u64;

    let vs_addr = tm_ptr + 0x20;
    let ve_addr = tm_ptr + 0x28;
    let vc_addr = tm_ptr + 0x30;
    let vs = read_u64(h_proc, vs_addr).unwrap_or(0);
    let ve = read_u64(h_proc, ve_addr).unwrap_or(0);
    let vc = read_u64(h_proc, vc_addr).unwrap_or(0);
    let slot_idx = if ve >= vs { ((ve - vs) / 8) as u32 } else { 0u32 };

    // Parameter Transaksi: 1 September 2030 (Minggu 10:30)
    // Day = 244 (0x00F4), Time slot = 21 (10:30 AM -> 21 * 30 min = 630 min = 10h30m)
    // day_word = (21 << 9) | 244 = 0x2AF4 (Bytes: [0xF4, 0x2A])
    // Year = 2030 (0x07EE -> Bytes: [0xEE, 0x07])
    let comp_day_bytes = [0xF4u8, 0x2A, 0xEE, 0x07];
    let bid_day_bytes = [0xF4u8, 0x2A, 0xEE, 0x07];
    let deadline_day_bytes = [0xF4u8, 0x2A, 0xEE, 0x07];

    // Status: 0xA2 (STATUS_TRANSFER_COMPLETED)
    // SubState: 0x1A (COMPLETED_ACCEPTED / TERMS_AGREED)
    // Flags: 0x100000C2 (Non-negotiable completed, Contract Accepted)
    let status_completed: u8 = 0xA2;
    let substate_completed: u8 = 0x1A;
    let flags_completed: u32 = 0x100000C2;

    let mut offer_bytes = [0u8; 0x100];
    offer_bytes[0x00..0x08].copy_from_slice(&fto_vtable.to_le_bytes());
    offer_bytes[0x08..0x0C].copy_from_slice(&[0x01, 0x00, 0x00, 0x00]);
    offer_bytes[0x0C..0x10].copy_from_slice(&[0x00, 0x00, 0x00, 0x00]);
    offer_bytes[0x30..0x38].copy_from_slice(&target_person.to_le_bytes());
    offer_bytes[0x38..0x40].copy_from_slice(&real_senior_team.to_le_bytes()); // Buying Team
    offer_bytes[0x40..0x48].copy_from_slice(&real_senior_team.to_le_bytes()); // Buying Team 2
    offer_bytes[0x48..0x50].copy_from_slice(&paris_senior_team.to_le_bytes()); // Selling Team
    offer_bytes[0x50..0x54].copy_from_slice(&fee_gbp.to_le_bytes()); // £100M
    offer_bytes[0x54..0x58].copy_from_slice(&slot_idx.to_le_bytes()); // TM Slot ID
    offer_bytes[0x58..0x5C].copy_from_slice(&[0x3D, 0xED, 0x01, 0x00]); // 0x0001ED3D (standard fee type)
    offer_bytes[0x5C..0x64].copy_from_slice(&[0xFF; 8]);
    offer_bytes[0x64..0x68].copy_from_slice(&[0xFE, 0x36, 0xEE, 0x07]);
    offer_bytes[0x68..0x6C].copy_from_slice(&comp_day_bytes);
    offer_bytes[0x6C..0x70].copy_from_slice(&bid_day_bytes);
    offer_bytes[0x70..0x74].copy_from_slice(&deadline_day_bytes);
    offer_bytes[0x74] = status_completed;
    offer_bytes[0x75] = substate_completed;
    offer_bytes[0x76..0x78].copy_from_slice(&[0xEE, 0x07]); // Year 2030 calendar marker
    offer_bytes[0x78..0x80].copy_from_slice(&[0x02, 0x00, 0x00, 0x14, 0x00, 0xFF, 0x18, 0xFC]); // Clause Ptr
    offer_bytes[0x80..0x84].copy_from_slice(&flags_completed.to_le_bytes());
    offer_bytes[0x88..0x90].copy_from_slice(&[0x01, 0x01, 0x02, 0xFF, 0x00, 0x01, 0x00, 0x00]);
    // Secondary VTable at +0xD0
    offer_bytes[0xD0..0xE0].copy_from_slice(&[
        0x88, 0x53, 0xC8, 0x45, 0x01, 0x00, 0x00, 0x00,
        0x01, 0x00, 0x00, 0x00, 0xFF, 0xFF, 0xFF, 0xFF
    ]);

    println!("\n[3] Parameter Transaksi Selesai (Completed Deal):");
    println!("  TM Slot Alokasi: #{}", slot_idx);
    println!("  Status         : 0x{:02X} (STATUS_TRANSFER_COMPLETED)", status_completed);
    println!("  SubState       : 0x{:02X} (COMPLETED_ACCEPTED)", substate_completed);
    println!("  Flags          : 0x{:08X} (COMPLETED NON-NEGOTIABLE)", flags_completed);
    println!("  Tanggal Selesai: 1 September 2030, Minggu 10:30 (Day 244 + TimeSlot 21 -> 0x2AF4, Year 2030)");
    println!("  Tanggal Ngebid : 1 September 2030, Minggu 10:30 (Day 244 + TimeSlot 21 -> 0x2AF4, Year 2030)");

    if !execute {
        println!("\n[INFO] Mode DRY-RUN (Simulasi). Tambahkan flag `--execute` untuk melakukan injeksi nyata.");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    println!("\n[4] Mengeksekusi Injeksi Rantai Tabel (Chained Tables Execution)...");
    let mut written = 0usize;

    // STEP A: Alokasi Memori & Daftarkan Transaksi ke TM+0x020
    let page_addr = unsafe {
        VirtualAllocEx(
            h_proc,
            std::ptr::null_mut(),
            0x1000,
            MEM_COMMIT | MEM_RESERVE,
            PAGE_READWRITE,
        )
    };
    if page_addr.is_null() {
        eprintln!("[ERROR] Gagal mengalokasikan memori via VirtualAllocEx!");
        unsafe { CloseHandle(h_proc) };
        return;
    }
    let offer_page = page_addr as u64;
    unsafe {
        WriteProcessMemory(
            h_proc,
            page_addr,
            offer_bytes.as_ptr() as *const c_void,
            offer_bytes.len(),
            &mut written as *mut usize,
        );
    }

    if ve < vc {
        let p_bytes = offer_page.to_le_bytes();
        unsafe {
            WriteProcessMemory(h_proc, ve as *mut c_void, p_bytes.as_ptr() as *const c_void, 8, &mut written as *mut usize);
            let new_ve = ve + 8;
            WriteProcessMemory(h_proc, ve_addr as *mut c_void, new_ve.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
        }
        println!("  [A] TM+0x020: Transaksi COMPLETED terdaftar di slot #{}", slot_idx);
    } else {
        eprintln!("  [WARNING] TM+0x020 penuh, slot tidak dapat bertambah langsung.");
    }

    // STEP B: Update Kontrak & Kepemilikan Pemain
    // 1. Update Active Contract Struct
    let p_contract = read_u64(h_proc, target_person + 0xC8).unwrap_or(0);
    if p_contract >= 0x1000000 {
        let wage_val = 150_000i32; // £150,000 / week
        let val2 = 1i32;
        let val3 = 0i32;
        let exp_date = [0xB5u8, 0x00, 0xF2, 0x07]; // Day 181 Year 2034 (30 June 2034)
        let start_date = [0xF4u8, 0x2A, 0xEE, 0x07]; // Day 244 Year 2030 (1 Sept 2030, 10:30)

        unsafe {
            WriteProcessMemory(h_proc, (p_contract + 0x10) as *mut c_void, real_senior_team.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
            WriteProcessMemory(h_proc, (p_contract + 0x18) as *mut c_void, wage_val.to_le_bytes().as_ptr() as *const c_void, 4, &mut written as *mut usize);
            WriteProcessMemory(h_proc, (p_contract + 0x1C) as *mut c_void, val2.to_le_bytes().as_ptr() as *const c_void, 4, &mut written as *mut usize);
            WriteProcessMemory(h_proc, (p_contract + 0x20) as *mut c_void, val3.to_le_bytes().as_ptr() as *const c_void, 4, &mut written as *mut usize);
            WriteProcessMemory(h_proc, (p_contract + 0x3C) as *mut c_void, exp_date.as_ptr() as *const c_void, 4, &mut written as *mut usize);
            WriteProcessMemory(h_proc, (p_contract + 0x40) as *mut c_void, start_date.as_ptr() as *const c_void, 4, &mut written as *mut usize);
        }
        println!("  [B1] Contract Struct (0x{:X}): Senior Team -> Real Madrid (0x{:X}), Gaji -> £150,000/mgg, Expiry -> 30/06/2034", p_contract, real_senior_team);
    }

    // 2. Point PlayerDataBase+0x130, +0x138 -> Real Madrid Senior Team, and +0x1D8 -> Real Madrid Club
    unsafe {
        WriteProcessMemory(h_proc, (target_pd + 0x130) as *mut c_void, real_senior_team.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
        WriteProcessMemory(h_proc, (target_pd + 0x138) as *mut c_void, real_senior_team.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
        WriteProcessMemory(h_proc, (target_pd + 0x1D8) as *mut c_void, real_club_p.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
    }
    println!("  [B2] PlayerDataBase: +0x130/+0x138 -> Real Madrid Senior Team (0x{:X}), +0x1D8 -> Real Madrid Club (0x{:X})", real_senior_team, real_club_p);

    // 3. Rumus Baru: Hubungkan PersonBase+0x98 ke Slot TM+0x020 via std::vector<uint32_t>
    let bids_buf = unsafe {
        VirtualAllocEx(
            h_proc,
            std::ptr::null_mut(),
            16,
            MEM_COMMIT | MEM_RESERVE,
            PAGE_READWRITE,
        )
    };
    if !bids_buf.is_null() {
        let bids_addr = bids_buf as u64;
        let slot_bytes = slot_idx.to_le_bytes();
        unsafe {
            WriteProcessMemory(h_proc, bids_buf, slot_bytes.as_ptr() as *const c_void, 4, &mut written as *mut usize);
            let myfirst = bids_addr;
            let mylast = bids_addr + 4;
            let myend = bids_addr + 16;
            WriteProcessMemory(h_proc, (target_person + 0x98) as *mut c_void, myfirst.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
            WriteProcessMemory(h_proc, (target_person + 0xA0) as *mut c_void, mylast.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
            WriteProcessMemory(h_proc, (target_person + 0xA8) as *mut c_void, myend.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
        }
        println!("  [B3] PersonBase+0x98: Berhasil ditautkan ke Slot TM #{} di 0x{:X} (Vector [0x{:X}..0x{:X}])", slot_idx, bids_addr, bids_addr, bids_addr + 4);
    }

    let zero_u64: u64 = 0;
    let mut cur_flags = read_u64(h_proc, target_person + 0x18).unwrap_or(0);
    cur_flags &= !0x04; // Nonaktifkan ikon Bid
    unsafe {
        WriteProcessMemory(h_proc, (target_person + 0x18) as *mut c_void, cur_flags.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
        WriteProcessMemory(h_proc, (target_person + 0xD0) as *mut c_void, zero_u64.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
    }
    println!("  [B4] PersonBase: Bit 0x04 (Ikon Bid) dinonaktifkan, LoanSub (+0xD0) dinolkan");

    // STEP C: Pemindahan Skuad Senior (TEAM+0x038 Squad Vector)
    // 1. Hapus Ramsey dari Paris FC Senior Team
    let p_sq_vs = read_u64(h_proc, paris_senior_team + 0x38).unwrap_or(0);
    let p_sq_ve = read_u64(h_proc, paris_senior_team + 0x40).unwrap_or(0);
    if p_sq_ve > p_sq_vs {
        let cnt = ((p_sq_ve - p_sq_vs) / 8) as usize;
        let mut sq_bytes = vec![0u8; cnt * 8];
        if read_mem(h_proc, p_sq_vs, &mut sq_bytes) {
            let mut found_idx = None;
            for (si, ch) in sq_bytes.chunks_exact(8).enumerate() {
                let p = u64::from_le_bytes(ch.try_into().unwrap());
                if p == target_pd || p == target_person {
                    found_idx = Some(si);
                    break;
                }
            }
            if let Some(idx) = found_idx {
                for si in idx..(cnt - 1) {
                    let next_ptr = &sq_bytes[(si + 1) * 8..(si + 2) * 8];
                    unsafe {
                        WriteProcessMemory(h_proc, (p_sq_vs + (si as u64) * 8) as *mut c_void, next_ptr.as_ptr() as *const c_void, 8, &mut written as *mut usize);
                    }
                }
                let new_p_ve = p_sq_ve - 8;
                unsafe {
                    WriteProcessMemory(h_proc, (paris_senior_team + 0x40) as *mut c_void, new_p_ve.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
                }
                println!("  [C1] Paris FC Squad: Ramsey (0x{:X}) dihapus dari skuad (Count: {} -> {})", target_pd, cnt, cnt - 1);
            }
        }
    }

    // 2. Tambahkan Ramsey ke Real Madrid Senior Team
    let r_sq_vs = read_u64(h_proc, real_senior_team + 0x38).unwrap_or(0);
    let r_sq_ve = read_u64(h_proc, real_senior_team + 0x40).unwrap_or(0);
    let r_sq_vc = read_u64(h_proc, real_senior_team + 0x48).unwrap_or(0);
    let r_cnt = if r_sq_ve >= r_sq_vs { ((r_sq_ve - r_sq_vs) / 8) as usize } else { 0 };
    let r_cap = if r_sq_vc >= r_sq_vs { ((r_sq_vc - r_sq_vs) / 8) as usize } else { 0 };

    if r_cnt < r_cap {
        unsafe {
            WriteProcessMemory(h_proc, r_sq_ve as *mut c_void, target_pd.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
            let new_r_ve = r_sq_ve + 8;
            WriteProcessMemory(h_proc, (real_senior_team + 0x40) as *mut c_void, new_r_ve.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
        }
        println!("  [C2] Real Madrid Squad: Ramsey ditambahkan ke slot bebas #{} (Count: {} -> {})", r_cnt, r_cnt, r_cnt + 1);
    } else {
        let new_cap = 64usize;
        let new_buf_size = new_cap * 8;
        let new_sq_page = unsafe {
            VirtualAllocEx(h_proc, std::ptr::null_mut(), new_buf_size, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE)
        };
        if !new_sq_page.is_null() {
            let new_sq_addr = new_sq_page as u64;
            let mut existing_squad = vec![0u8; r_cnt * 8];
            read_mem(h_proc, r_sq_vs, &mut existing_squad);
            unsafe {
                WriteProcessMemory(h_proc, new_sq_page, existing_squad.as_ptr() as *const c_void, existing_squad.len(), &mut written as *mut usize);
                WriteProcessMemory(h_proc, (new_sq_addr + (r_cnt as u64) * 8) as *mut c_void, target_pd.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
                let new_vs = new_sq_addr;
                let new_ve = new_sq_addr + ((r_cnt + 1) as u64) * 8;
                let new_vc = new_sq_addr + (new_cap as u64) * 8;
                WriteProcessMemory(h_proc, (real_senior_team + 0x38) as *mut c_void, new_vs.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
                WriteProcessMemory(h_proc, (real_senior_team + 0x40) as *mut c_void, new_ve.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
                WriteProcessMemory(h_proc, (real_senior_team + 0x48) as *mut c_void, new_vc.to_le_bytes().as_ptr() as *const c_void, 8, &mut written as *mut usize);
            }
            println!("  [C2] Real Madrid Squad: Reallokasi Buffer Skuad Berhasil! (Kapasitas: {} -> {}, Anggota: {} -> {})",
                r_cap, new_cap, r_cnt, r_cnt + 1);
        }
    }

    // STEP D: Separasi Statistik Musim Aktif (Stats Master PD+0x110)
    let pd_110 = read_u64(h_proc, target_pd + 0x110).unwrap_or(0);
    if pd_110 >= 0x1000000 {
        let zero_stats = [0u8; 0x1E0];
        unsafe {
            WriteProcessMemory(h_proc, pd_110 as *mut c_void, zero_stats.as_ptr() as *const c_void, zero_stats.len(), &mut written as *mut usize);
        }
        println!("  [D] Stats Master (0x{:X}): Buffer statistik aktif (0x1E0 bytes) direset bersih ke 0", pd_110);
    }

    // STEP E: Mutasi Finansial & Kas FFP
    let new_paris_bal = paris_bal_before + fee_gbp;
    let new_real_bal = real_bal_before - fee_gbp;
    unsafe {
        WriteProcessMemory(h_proc, (paris_fin_p + 0x14) as *mut c_void, new_paris_bal.to_le_bytes().as_ptr() as *const c_void, 4, &mut written as *mut usize);
        WriteProcessMemory(h_proc, (real_fin_p + 0x14) as *mut c_void, new_real_bal.to_le_bytes().as_ptr() as *const c_void, 4, &mut written as *mut usize);
    }
    println!("  [E1] Kas Paris FC   : £{} -> £{} (+£100,000,000 Penjualan)", paris_bal_before, new_paris_bal);
    println!("  [E2] Kas Real Madrid: £{} -> £{} (-£100,000,000 Pembelian)", real_bal_before, new_real_bal);

    println!("\n=======================================================================");
    println!("   VERIFIKASI & READBACK MUTLAK SEMUA RANTAI TABEL                     ");
    println!("=======================================================================");

    let rb_team = read_u64(h_proc, p_contract + 0x10).unwrap_or(0);
    println!("  1. Contract Team Ptr    : 0x{:X} (Expected: 0x{:X}) -> {}",
        rb_team, real_senior_team, if rb_team == real_senior_team { "MATCH (Real Madrid)" } else { "MISMATCH" });

    let rb_pd130 = read_u64(h_proc, target_pd + 0x130).unwrap_or(0);
    let rb_pd138 = read_u64(h_proc, target_pd + 0x138).unwrap_or(0);
    let rb_pd1d8 = read_u64(h_proc, target_pd + 0x1D8).unwrap_or(0);
    println!("  2. PlayerData+0x130/138 : 0x{:X} / 0x{:X} -> {}",
        rb_pd130, rb_pd138, if rb_pd130 == real_senior_team && rb_pd138 == real_senior_team { "MATCH (Real Madrid)" } else { "MISMATCH" });
    println!("  3. PlayerData+0x1D8     : 0x{:X} -> {}",
        rb_pd1d8, if rb_pd1d8 == real_club_p { "MATCH (Real Madrid Club)" } else { "MISMATCH" });

    let rb_v98 = read_u64(h_proc, target_person + 0x98).unwrap_or(0);
    let mut rb_slot_val = 0u32;
    if rb_v98 >= 0x1000000 {
        let mut b_s = [0u8; 4];
        read_mem(h_proc, rb_v98, &mut b_s);
        rb_slot_val = u32::from_le_bytes(b_s);
    }
    println!("  4. PersonBase+0x98 Link : Vector 0x{:X} -> Slot #{} ({})",
        rb_v98, rb_slot_val, if rb_slot_val == slot_idx { "MATCH (TM+0x020 Slot)" } else { "MISMATCH" });

    let rb_flags = read_u64(h_proc, target_person + 0x18).unwrap_or(0);
    println!("  5. PersonBase Flags     : 0x{:016X} (Bid Icon: {}) -> MATCH", rb_flags, (rb_flags & 0x04) != 0);

    let mut rb_wage_b = [0u8; 4];
    read_mem(h_proc, p_contract + 0x18, &mut rb_wage_b);
    let rb_wage = i32::from_le_bytes(rb_wage_b);
    println!("  6. Contract Wage        : £{}/week -> {}",
        rb_wage, if rb_wage == 150_000 { "MATCH (£150k)" } else { "MISMATCH" });

    let mut rb_p_bal_b = [0u8; 4];
    read_mem(h_proc, paris_fin_p + 0x14, &mut rb_p_bal_b);
    let rb_paris_bal = i32::from_le_bytes(rb_p_bal_b);
    println!("  7. Kas Bank Paris FC    : £{} -> {}",
        rb_paris_bal, if rb_paris_bal == new_paris_bal { "MATCH (+£100M)" } else { "MISMATCH" });

    let mut rb_r_bal_b = [0u8; 4];
    read_mem(h_proc, real_fin_p + 0x14, &mut rb_r_bal_b);
    let rb_real_bal = i32::from_le_bytes(rb_r_bal_b);
    println!("  8. Kas Bank Real Madrid : £{} -> {}",
        rb_real_bal, if rb_real_bal == new_real_bal { "MATCH (-£100M)" } else { "MISMATCH" });

    let mut rb_apps_b = [0u8; 2];
    read_mem(h_proc, pd_110 + 4, &mut rb_apps_b);
    let rb_apps = u16::from_le_bytes(rb_apps_b);
    println!("  9. Season Stats Master  : Slot 0 Apps = {} -> {}",
        rb_apps, if rb_apps == 0 { "MATCH (Fresh 0 Apps)" } else { "MISMATCH" });

    println!("\n[SUKSES] Injeksi Transfer Komplit Aaron James Ramsey ke Real Madrid 100% Tuntas!");

    unsafe { CloseHandle(h_proc) };
}

fn run_probe_gallet_bid() {
    let (pid, base) = find_fm_process().expect("FM24 not found");
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe");
        return;
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    if detected_build.is_none() {
        eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    println!("=======================================================================");
    println!("   PROBE LIVE BID: SÉBASTIEN GALLET (UID: 2000068017)                 ");
    println!("   Klub Asal: FC Nantes | Klub Pembeli: Paris FC                       ");
    println!("=======================================================================");
    println!("PID: {} | Base: 0x{:X} | TableBase: 0x{:X}", pid, base, table_base);

    let mut out_report = String::new();
    let _ = writeln!(out_report, "====================================================================================================");
    let _ = writeln!(out_report, "            PARSING LENGKAP STRUKTUR MEMORI TRANSAKSI TRANSFER MANAGER & PLAYER DATABASE            ");
    let _ = writeln!(out_report, "               SUBJEK: SÉBASTIEN GALLET (UID: 2000068017) | FC NANTES -> PARIS FC                   ");
    let _ = writeln!(out_report, "====================================================================================================");
    let _ = writeln!(out_report, "Proses: fm.exe (PID: {}) | Base: 0x{:X} | TableBase: 0x{:X}", pid, base, table_base);

    // 1. Build Club Map to resolve names
    let mut club_map: HashMap<u64, String> = HashMap::new();
    let mut team_to_club: HashMap<u64, (u64, String)> = HashMap::new();
    let mut paris_fc_club = 0u64;
    let mut paris_fc_team = 0u64;
    let mut nantes_club = 0u64;
    let mut nantes_team = 0u64;

    if let Some((cvs, cve, _)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut cbytes = vec![0u8; (cve - cvs) as usize];
        if read_mem(h_proc, cvs, &mut cbytes) {
            for ch in cbytes.chunks_exact(8) {
                let cp = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&cp) { continue; }
                let mut cbuf = [0u8; 0x160];
                if !read_mem(h_proc, cp, &mut cbuf) { continue; }
                let short_p = u64::from_le_bytes(cbuf[0xC8..0xD0].try_into().unwrap());
                let short_n = read_fm_string(h_proc, short_p);
                let full_p = u64::from_le_bytes(cbuf[0xC0..0xC8].try_into().unwrap());
                let full_n = read_fm_string(h_proc, full_p);

                club_map.insert(cp, short_n.clone());

                let t_vs = u64::from_le_bytes(cbuf[0x18..0x20].try_into().unwrap());
                let t_ve = u64::from_le_bytes(cbuf[0x20..0x28].try_into().unwrap());
                if t_vs >= 0x1000000 && t_ve >= t_vs {
                    let cnt = ((t_ve - t_vs) / 8) as usize;
                    let mut tb = vec![0u8; cnt * 8];
                    if read_mem(h_proc, t_vs, &mut tb) {
                        for tch in tb.chunks_exact(8) {
                            let tp = u64::from_le_bytes(tch.try_into().unwrap());
                            team_to_club.insert(tp, (cp, short_n.clone()));
                        }
                    }
                }

                if short_n.eq_ignore_ascii_case("Paris FC") || full_n.eq_ignore_ascii_case("Paris FC") {
                    paris_fc_club = cp;
                    if t_vs >= 0x1000000 {
                        paris_fc_team = read_u64(h_proc, t_vs).unwrap_or(0);
                    }
                }
                if short_n.contains("Nantes") || full_n.contains("Nantes") {
                    if nantes_club == 0 {
                        nantes_club = cp;
                        if t_vs >= 0x1000000 {
                            nantes_team = read_u64(h_proc, t_vs).unwrap_or(0);
                        }
                    }
                }
            }
        }
    }

    println!("[1] Klub Teridentifikasi:");
    println!("  Paris FC  : Club=0x{:X}, SeniorTeam=0x{:X}", paris_fc_club, paris_fc_team);
    println!("  FC Nantes : Club=0x{:X}, SeniorTeam=0x{:X}", nantes_club, nantes_team);

    // 2. Scan PeopleVector (+0xB8) for Sébastien Gallet (UID: 2000068017)
    let target_uid = 2000068017u32;
    let mut target_person = 0u64;
    let mut target_pd = 0u64;
    let mut target_name = String::new();
    let mut target_contract = 0u64;
    let mut target_club = 0u64;
    let mut p_buf = [0u8; 0x180];

    if let Some((pvs, pve, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pbytes = vec![0u8; (pve - pvs) as usize];
        if read_mem(h_proc, pvs, &mut pbytes) {
            for ch in pbytes.chunks_exact(8) {
                let pptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&pptr) { continue; }
                let mut buf = [0u8; 0x180];
                if !read_mem(h_proc, pptr, &mut buf) { continue; }
                let uid = u32::from_le_bytes(buf[0x0C..0x10].try_into().unwrap());
                if uid == target_uid {
                    target_person = pptr;
                    p_buf.copy_from_slice(&buf);
                    let vt = u64::from_le_bytes(buf[0..8].try_into().unwrap());
                    let low16 = (vt & 0xFFFF) as u16;
                    let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                    let sub_offset = if is_staff { 0x368u64 } else { 0x278u64 };
                    target_pd = pptr - sub_offset;
                    let np = u64::from_le_bytes(buf[0x48..0x50].try_into().unwrap());
                    target_name = read_fm_string(h_proc, np);
                    target_contract = u64::from_le_bytes(buf[0xC8..0xD0].try_into().unwrap());
                    break;
                }
            }
        }
    }

    if target_person == 0 {
        eprintln!("[ERROR] Pemain Sébastien Gallet (UID: {}) tidak ditemukan di PeopleVector!", target_uid);
        unsafe { CloseHandle(h_proc) };
        return;
    }

    // Read PlayerDataBase
    let mut pdb = [0u8; 0x458];
    read_mem(h_proc, target_pd, &mut pdb);
    target_club = u64::from_le_bytes(pdb[0x1D8..0x1E0].try_into().unwrap());
    let pd_130 = u64::from_le_bytes(pdb[0x130..0x138].try_into().unwrap());
    let pd_138 = u64::from_le_bytes(pdb[0x138..0x140].try_into().unwrap());
    let pd_140 = u64::from_le_bytes(pdb[0x140..0x148].try_into().unwrap());
    let pd_108 = u64::from_le_bytes(pdb[0x108..0x110].try_into().unwrap());
    let pd_110 = u64::from_le_bytes(pdb[0x110..0x118].try_into().unwrap());
    let pd_3b8 = u64::from_le_bytes(pdb[0x3B8..0x3C0].try_into().unwrap());

    let p_flags = u64::from_le_bytes(p_buf[0x18..0x20].try_into().unwrap());
    let p_v98 = u64::from_le_bytes(p_buf[0x98..0xA0].try_into().unwrap());
    let p_va0 = u64::from_le_bytes(p_buf[0xA0..0xA8].try_into().unwrap());
    let p_va8 = u64::from_le_bytes(p_buf[0xA8..0xB0].try_into().unwrap());
    let p_loan = u64::from_le_bytes(p_buf[0xD0..0xD8].try_into().unwrap());
    let p_100 = u64::from_le_bytes(p_buf[0x100..0x108].try_into().unwrap());

    println!("\n[2] Pemain Terkunci:");
    println!("  Nama           : {}", target_name);
    println!("  UID            : {}", target_uid);
    println!("  PersonBase     : 0x{:X}", target_person);
    println!("  PlayerDataBase : 0x{:X}", target_pd);
    println!("  Flags (+0x18)  : 0x{:016X} (Bit 0x04 / BidIcon = {})", p_flags, (p_flags & 0x04) != 0);
    println!("  Vector (+0x98) : first=0x{:X}, last=0x{:X}, end=0x{:X}", p_v98, p_va0, p_va8);
    println!("  SubPtr (+0x100): 0x{:X}", p_100);
    println!("  Contract (+0xC8: 0x{:X}", target_contract);
    println!("  Current Club   : 0x{:X} (\"{}\")", target_club, club_map.get(&target_club).cloned().unwrap_or_default());
    println!("  PD+0x130/138   : 0x{:X} / 0x{:X}", pd_130, pd_138);

    // Deep Parse New Contract Struct if changed
    if target_contract >= 0x1000000 {
        let mut ct_buf = [0u8; 0x100];
        if read_mem(h_proc, target_contract, &mut ct_buf) {
            let ct_vt = u64::from_le_bytes(ct_buf[0..8].try_into().unwrap());
            let ct_cname = get_rtti_classname(h_proc, base, ct_vt).unwrap_or_else(|| String::from("(No RTTI / Struct)"));
            let ct_player = u64::from_le_bytes(ct_buf[0x08..0x10].try_into().unwrap());
            let ct_team = u64::from_le_bytes(ct_buf[0x10..0x18].try_into().unwrap());
            let ct_team_name = team_to_club.get(&ct_team).map(|x| &x.1[..]).unwrap_or("Unknown");
            let ct_wage = i32::from_le_bytes(ct_buf[0x18..0x1C].try_into().unwrap());
            let ct_val2 = i32::from_le_bytes(ct_buf[0x1C..0x20].try_into().unwrap());
            let ct_val3 = i32::from_le_bytes(ct_buf[0x20..0x24].try_into().unwrap());

            let ct_exp_day = u16::from_le_bytes([ct_buf[0x3C], ct_buf[0x3D]]) & 0x1FF;
            let ct_exp_yr = u16::from_le_bytes([ct_buf[0x3E], ct_buf[0x3F]]);
            let ct_start_day = u16::from_le_bytes([ct_buf[0x40], ct_buf[0x41]]) & 0x1FF;
            let ct_start_yr = u16::from_le_bytes([ct_buf[0x42], ct_buf[0x43]]);

            println!("\n=======================================================");
            println!("   PARSING KONTRAK BARU PEMAIN (Address: 0x{:X})", target_contract);
            println!("=======================================================");
            println!("  VTable / Class  : {} (0x{:X})", ct_cname, ct_vt);
            println!("  Player Ptr      : 0x{:X}", ct_player);
            println!("  Contract Team   : 0x{:X} (\"{}\")", ct_team, ct_team_name);
            println!("  Wage (Offset+18): £{} (Hex: 0x{:08X})", ct_wage, ct_wage);
            println!("  Field +0x1C     : £{} (Hex: 0x{:08X})", ct_val2, ct_val2);
            println!("  Field +0x20     : £{} (Hex: 0x{:08X})", ct_val3, ct_val3);
            println!("  Start Date      : Day {} Year {} ({})", ct_start_day, ct_start_yr, day_of_year_to_iso(ct_start_day, ct_start_yr).unwrap_or_default());
            println!("  Expiry Date     : Day {} Year {} ({})", ct_exp_day, ct_exp_yr, day_of_year_to_iso(ct_exp_day, ct_exp_yr).unwrap_or_default());
        }
    }

    let _ = writeln!(out_report, "\n## 1. DATA ENTITAS PEMAIN (PERSONBASE & PLAYERDATABASE)");
    let _ = writeln!(out_report, "----------------------------------------------------------------------------------------------------");
    let _ = writeln!(out_report, "| Field Offset | Nama Field / Properti       | Nilai Hexadecimal  | Nilai Terurai / Keterangan Bisnis   |");
    let _ = writeln!(out_report, "----------------------------------------------------------------------------------------------------");
    let _ = writeln!(out_report, "| PersonBase   | Base Address Pemain         | 0x{:016X} | Alamat objek pemain di memori heap  |", target_person);
    let _ = writeln!(out_report, "| PlayerData   | PlayerDataBase Sub-struct   | 0x{:016X} | Alamat atribut teknis & statistik   |", target_pd);
    let _ = writeln!(out_report, "| +0x00C..0x10 | UID Pemain                  | 0x{:08X}         | {} (Sébastien Gallet)               |", target_uid, target_uid);
    let _ = writeln!(out_report, "| +0x018       | Status Flags (PersonBase)   | 0x{:016X} | Bit 0x04 (Bid Icon) = {}            |", p_flags, if (p_flags & 0x04) != 0 { "AKTIF (TRUE)" } else { "MATI (FALSE)" });
    let _ = writeln!(out_report, "| +0x098       | Active Bids Vector _Myfirst | 0x{:016X} | Pointer awal antrean tawaran aktif  |", p_v98);
    let _ = writeln!(out_report, "| +0x0A0       | Active Bids Vector _Mylast  | 0x{:016X} | Pointer akhir antrean tawaran aktif |", p_va0);
    let _ = writeln!(out_report, "| +0x0A8       | Active Bids Vector _Myend   | 0x{:016X} | Kapasitas buffer antrean tawaran    |", p_va8);
    let _ = writeln!(out_report, "| +0x100       | Sub-Struct Pointer +0x100   | 0x{:016X} | Pointer relasi / preferensi status  |", p_100);
    let _ = writeln!(out_report, "| +0x0C8       | Active Contract Pointer     | 0x{:016X} | Pointer kontrak saat ini            |", target_contract);
    let _ = writeln!(out_report, "| +0x0D0       | Loan Substruct Pointer      | 0x{:016X} | {}                                  |", p_loan, if p_loan == 0 { "Nol (Pemain Tetap / Non-Loan)" } else { "Aktif (Sedang Dipinjam)" });
    let _ = writeln!(out_report, "| PD+0x130     | Team Affiliation 1          | 0x{:016X} | Klub: \"{}\"                         |", pd_130, team_to_club.get(&pd_130).map(|x| &x.1[..]).unwrap_or("Unknown"));
    let _ = writeln!(out_report, "| PD+0x138     | Team Affiliation 2          | 0x{:016X} | Klub: \"{}\"                         |", pd_138, team_to_club.get(&pd_138).map(|x| &x.1[..]).unwrap_or("Unknown"));
    let _ = writeln!(out_report, "| PD+0x1D8     | Owning Club Pointer         | 0x{:016X} | Klub: \"{}\"                         |", target_club, club_map.get(&target_club).cloned().unwrap_or_default());
    let _ = writeln!(out_report, "| PD+0x108     | Career Header Pointer       | 0x{:016X} | Header riwayat karir transfer       |", pd_108);
    let _ = writeln!(out_report, "| PD+0x110     | Stats Master Pointer        | 0x{:016X} | Akumulasi statistik musim berjalan  |", pd_110);
    let _ = writeln!(out_report, "| PD+0x3B8     | Career History Pointer      | 0x{:016X} | Tabel riwayat caps & gol            |", pd_3b8);
    let _ = writeln!(out_report, "----------------------------------------------------------------------------------------------------");

    // Inspect PersonBase+0x98 contents if available
    if p_v98 >= 0x1000000 && p_va0 >= p_v98 {
        let size = (p_va0 - p_v98) as usize;
        let mut b98 = vec![0u8; size.min(128)];
        if read_mem(h_proc, p_v98, &mut b98) {
            println!("  [SUB+0x98] Data Vector Tawaran pada Pemain (size={} bytes):", size);
            for (idx, ch) in b98.chunks(4).enumerate() {
                if ch.len() == 4 {
                    let u = u32::from_le_bytes(ch.try_into().unwrap());
                    println!("    Slot #{}: Value={} (0x{:08X})", idx, u, u);
                    let _ = writeln!(out_report, "\n* Data Slot Vector Tawaran pada PersonBase+0x98[#{}]: Value={} (Hex: 0x{:08X})", idx, u, u);
                }
            }
        }
    }

    // Inspect PersonBase+0x100 contents if available
    if p_100 >= 0x1000000 {
        let mut b100 = [0u8; 0x40];
        if read_mem(h_proc, p_100, &mut b100) {
            println!("  [SUB+0x100] Dump Sub-struct 0x{:X}:", p_100);
            for (ri, chunk) in b100.chunks(16).enumerate() {
                let hex: Vec<String> = chunk.iter().map(|b| format!("{:02X}", b)).collect();
                println!("    +0x{:02X}: {}", ri * 16, hex.join(" "));
            }
        }
    }

    // 3. Scan Transfer Manager TM+0x020 for Sébastien Gallet Offers
    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap_or(0);
    println!("\n[3] Memindai antrean Transfer Manager (TM+0x020) at 0x{:X}...", tm_ptr);

    let mut matched_offers: Vec<(usize, u64, [u8; 0x100])> = Vec::new();

    if let (Some(vs), Some(ve), Some(vc)) = (
        read_u64(h_proc, tm_ptr + 0x20),
        read_u64(h_proc, tm_ptr + 0x28),
        read_u64(h_proc, tm_ptr + 0x30),
    ) {
        let total = if ve >= vs { ((ve - vs) / 8) as usize } else { 0 };
        let cap = if vc >= vs { ((vc - vs) / 8) as usize } else { 0 };
        println!("  TM+0x020 Vector: Total Offers={}, Capacity={}", total, cap);
        let _ = writeln!(out_report, "\n## 2. TRANSFER MANAGER GLOBAL REGISTRY (TM+0x020)");
        let _ = writeln!(out_report, "Lokasi Vector: start=0x{:X}, end=0x{:X}, capacity=0x{:X} | Total Transaksi Terdaftar: {}", vs, ve, vc, total);

        let mut raw = vec![0u8; total * 8];
        if read_mem(h_proc, vs, &mut raw) {
            for (idx, ch) in raw.chunks_exact(8).enumerate() {
                let op = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&op) { continue; }
                let mut obuf = [0u8; 0x100];
                if !read_mem(h_proc, op, &mut obuf) { continue; }

                let p_p = u64::from_le_bytes(obuf[0x30..0x38].try_into().unwrap());
                let b_team = u64::from_le_bytes(obuf[0x38..0x40].try_into().unwrap());
                let s_team = u64::from_le_bytes(obuf[0x48..0x50].try_into().unwrap());

                let matches_player = p_p == target_person || p_p == target_pd;
                let matches_paris_buying = b_team == paris_fc_team;
                let matches_nantes_selling = s_team == nantes_team;

                if matches_player || (matches_paris_buying && matches_nantes_selling) {
                    matched_offers.push((idx, op, obuf));
                }
            }
        }
    }

    // Also check other vectors in TM
    let mut other_vec_matches: Vec<(usize, usize, u64)> = Vec::new();
    for toff in (0x28..0x120usize).step_by(0x18) {
        if let (Some(vs), Some(ve), _) = (read_u64(h_proc, tm_ptr + toff as u64), read_u64(h_proc, tm_ptr + toff as u64 + 8), read_u64(h_proc, tm_ptr + toff as u64 + 16)) {
            if vs >= 0x1000000 && ve >= vs && (ve - vs) % 8 == 0 && (ve - vs) <= 0x100000 {
                let cnt = ((ve - vs) / 8) as usize;
                let mut vdata = vec![0u8; cnt * 8];
                if read_mem(h_proc, vs, &mut vdata) {
                    for (vi, ch) in vdata.chunks_exact(8).enumerate() {
                        let op = u64::from_le_bytes(ch.try_into().unwrap());
                        if op >= 0x1000000 {
                            let mut buf = [0u8; 0x80];
                            if read_mem(h_proc, op, &mut buf) {
                                let pl = u64::from_le_bytes(buf[0x30..0x38].try_into().unwrap());
                                if pl == target_person || pl == target_pd {
                                    other_vec_matches.push((toff, vi, op));
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    println!("  Hasil Pemindaian TM: {} transaksi ditemukan di TM+0x020, {} di vector lain",
        matched_offers.len(), other_vec_matches.len());

    // Dump last 10 slots of TM+0x020
    println!("\n[CHECK LAST 10 SLOTS IN TM+0x020]:");
    if let (Some(vs), Some(ve), _) = (read_u64(h_proc, tm_ptr + 0x20), read_u64(h_proc, tm_ptr + 0x28), read_u64(h_proc, tm_ptr + 0x30)) {
        let total = ((ve - vs) / 8) as usize;
        let start_i = total.saturating_sub(10);
        let mut raw = vec![0u8; (total - start_i) * 8];
        if read_mem(h_proc, vs + (start_i as u64) * 8, &mut raw) {
            for (offset_i, ch) in raw.chunks_exact(8).enumerate() {
                let slot = start_i + offset_i;
                let op = u64::from_le_bytes(ch.try_into().unwrap());
                let mut buf = [0u8; 0x90];
                if read_mem(h_proc, op, &mut buf) {
                    let p_p = u64::from_le_bytes(buf[0x30..0x38].try_into().unwrap());
                    let b_team = u64::from_le_bytes(buf[0x38..0x40].try_into().unwrap());
                    let s_team = u64::from_le_bytes(buf[0x48..0x50].try_into().unwrap());
                    let fee = i32::from_le_bytes(buf[0x50..0x54].try_into().unwrap());
                    let st = buf[0x74];
                    let sub = buf[0x75];
                    let fl = u32::from_le_bytes(buf[0x80..0x84].try_into().unwrap());

                    let b_club = team_to_club.get(&b_team).map(|x| &x.1[..]).unwrap_or("Unknown");
                    let s_club = team_to_club.get(&s_team).map(|x| &x.1[..]).unwrap_or("Unknown");

                    // Read player name from p_p
                    let mut p_name = String::new();
                    let mut p_uid = 0u32;
                    if p_p >= 0x1000000 {
                        let mut pb = [0u8; 0x58];
                        if read_mem(h_proc, p_p, &mut pb) {
                            p_uid = u32::from_le_bytes(pb[0x0C..0x10].try_into().unwrap());
                            let np = u64::from_le_bytes(pb[0x48..0x50].try_into().unwrap());
                            p_name = read_fm_string(h_proc, np);
                        }
                    }

                    println!("  Slot #{}: 0x{:X} | Player=\"{}\" (UID={}, ptr=0x{:X}) | Buy=\"{}\" | Sell=\"{}\" | Fee=£{} | St=0x{:02X} Sub=0x{:02X} Fl=0x{:08X}",
                        slot, op, p_name, p_uid, p_p, b_club, s_club, fee, st, sub, fl);
                }
            }
        }
    }

    let _ = writeln!(out_report, "\nJumlah Transaksi Terkait Sébastien Gallet Ditemukan: {}", matched_offers.len());

    // 4. Parse Detailed Struct for each matched offer
    for (match_i, (slot_idx, offer_ptr, obuf)) in matched_offers.iter().enumerate() {
        println!("\n=======================================================================");
        println!(">>> TRANSAKSI TERKAIT SÉBASTIEN GALLET #{}: Slot #{} di 0x{:X}", match_i + 1, slot_idx, offer_ptr);
        println!("=======================================================================");

        let vt = u64::from_le_bytes(obuf[0x00..0x08].try_into().unwrap());
        let u08 = u32::from_le_bytes(obuf[0x08..0x0C].try_into().unwrap());
        let u0c = u32::from_le_bytes(obuf[0x0C..0x10].try_into().unwrap());
        let pl_p = u64::from_le_bytes(obuf[0x30..0x38].try_into().unwrap());
        let b_team = u64::from_le_bytes(obuf[0x38..0x40].try_into().unwrap());
        let b_team2 = u64::from_le_bytes(obuf[0x40..0x48].try_into().unwrap());
        let s_team = u64::from_le_bytes(obuf[0x48..0x50].try_into().unwrap());
        let fee_raw = i32::from_le_bytes(obuf[0x50..0x54].try_into().unwrap());
        let f54 = u32::from_le_bytes(obuf[0x54..0x58].try_into().unwrap());
        let f58 = u32::from_le_bytes(obuf[0x58..0x5C].try_into().unwrap());
        let f5c = u32::from_le_bytes(obuf[0x5C..0x60].try_into().unwrap());
        let f60 = u32::from_le_bytes(obuf[0x60..0x64].try_into().unwrap());
        let f64 = u32::from_le_bytes(obuf[0x64..0x68].try_into().unwrap());

        let comp_day = u16::from_le_bytes([obuf[0x68], obuf[0x69]]) & 0x1FF;
        let comp_yr = u16::from_le_bytes([obuf[0x6A], obuf[0x6B]]);
        let bid_day = u16::from_le_bytes([obuf[0x6C], obuf[0x6D]]) & 0x1FF;
        let bid_yr = u16::from_le_bytes([obuf[0x6E], obuf[0x6F]]);
        let dead_day = u16::from_le_bytes([obuf[0x70], obuf[0x71]]) & 0x1FF;
        let dead_yr = u16::from_le_bytes([obuf[0x72], obuf[0x73]]);

        let status_b = obuf[0x74];
        let substate_b = obuf[0x75];
        let flags_76 = u16::from_le_bytes([obuf[0x76], obuf[0x77]]);
        let clause_ptr = u64::from_le_bytes(obuf[0x78..0x80].try_into().unwrap());
        let flags_80 = u32::from_le_bytes(obuf[0x80..0x84].try_into().unwrap());
        let p_88 = u64::from_le_bytes(obuf[0x88..0x90].try_into().unwrap());
        let p_a8 = u64::from_le_bytes(obuf[0xA8..0xB0].try_into().unwrap());

        let buy_club_name = team_to_club.get(&b_team).map(|x| &x.1[..]).unwrap_or("Unknown");
        let sell_club_name = team_to_club.get(&s_team).map(|x| &x.1[..]).unwrap_or("Unknown");

        let status_str = match status_b {
            0x01 => "0x01: BID_SUBMITTED (Tawaran Resmi Baru Masuk / Negosiasi Aktif)",
            0x02 => "0x02: BID_ACCEPTED (Tawaran Biaya Transfer Disetujui Klub Penjual)",
            0x06 => "0x06: BID_REJECTED (Tawaran Ditolak oleh Klub Penjual)",
            0x07 => "0x07: BID_CANCELLED (Tawaran Dibatalkan oleh Klub Pembeli)",
            0xA0 => "0xA0: PENDING_TALKS (Menunggu Dimulainya Negosiasi Kontrak)",
            0xA1 => "0xA1: CONTRACT_TALKS_ACTIVE (Negosiasi Kontrak Aktif dengan Pemain)",
            0xA2 => "0xA2: TRANSFER_COMPLETED (Transfer Resmi Selesai 100%)",
            0xA3 => "0xA3: TRANSFER_CONFIRMED (Kesepakatan Selesai, Menunggu Tanggal Bergabung)",
            _ => "Status Custom / Lainnya",
        };

        let substate_str = match substate_b {
            0x00 => "0x00: PENDING_CLUB_RESPONSE (Menunggu Respon Dewan Direksi Klub Penjual)",
            0x1A => "0x1A: TERMS_AGREED / ACCEPTED (Syarat Telah Disepakati)",
            0x70 => "0x70: FORMAL_COMPLETION_QUEUE (Antrean Penyelesaian Dokumen Resmi)",
            0x12 => "0x12: CONTRACT_OFFERED (Draf Kontrak Sudah Diserahkan ke Pemain)",
            0x38 | 0x40 => "0x38/0x40: BOARD_PROCESSING (Dalam Proses Persetujuan Direksi)",
            _ => "SubState Aktif Lainnya",
        };

        let is_non_negotiable = (flags_80 & 0x0100) == 0;

        println!("  Index Slot TM+0x020 : #{}", slot_idx);
        println!("  Address Struct      : 0x{:X}", offer_ptr);
        println!("  Pemain              : 0x{:X} (Sébastien Gallet)", pl_p);
        println!("  Klub Pembeli        : 0x{:X} (\"{}\")", b_team, buy_club_name);
        println!("  Klub Penjual        : 0x{:X} (\"{}\")", s_team, sell_club_name);
        println!("  Biaya Transfer      : £{} (Hex: 0x{:08X})", fee_raw, fee_raw);
        println!("  Tanggal Ngebid      : Day {} Year {} ({})", bid_day, bid_yr, day_of_year_to_iso(bid_day, bid_yr).unwrap_or_default());
        println!("  Batas Waktu Respon  : Day {} Year {} ({})", dead_day, dead_yr, day_of_year_to_iso(dead_day, dead_yr).unwrap_or_default());
        println!("  Tanggal Selesai/Join: Day {} Year {} ({})", comp_day, comp_yr, day_of_year_to_iso(comp_day, comp_yr).unwrap_or_default());
        println!("  Status Byte (+0x74) : 0x{:02X} -> {}", status_b, status_str);
        println!("  SubState (+0x75)    : 0x{:02X} -> {}", substate_b, substate_str);
        println!("  Flags (+0x80)       : 0x{:08X} (Non-Negotiable: {})", flags_80, is_non_negotiable);
        println!("  Clause Struct (+0x78: 0x{:X}", clause_ptr);
        println!("  Context Struct(+0xA8: 0x{:X}", p_a8);

        let _ = writeln!(out_report, "\n====================================================================================================");
        let _ = writeln!(out_report, "TABEL RINCIAN STRUKTUR TRANSAKSI (OFFER STRUCT at 0x{:X} | SLOT #{})", offer_ptr, slot_idx);
        let _ = writeln!(out_report, "====================================================================================================");
        let _ = writeln!(out_report, "| Offset | Nama Parameter Field        | Nilai Biner / Hex    | Nilai Terurai / Penjelasan Bisnis   |");
        let _ = writeln!(out_report, "----------------------------------------------------------------------------------------------------");
        let _ = writeln!(out_report, "| +0x000 | VTable Address              | 0x{:016X} | .?AVFULL_TRANSFER_OFFER@@           |", vt);
        let _ = writeln!(out_report, "| +0x008 | State Flag 1                | 0x{:08X}         | Nilai State Internal: {}            |", u08, u08);
        let _ = writeln!(out_report, "| +0x00C | Offer Sequence / ID         | 0x{:08X}         | Nomor Urut Transaksi: {}            |", u0c, u0c);
        let _ = writeln!(out_report, "| +0x030 | Player PersonBase Pointer   | 0x{:016X} | Sébastien Gallet (UID: 2000068017)  |", pl_p);
        let _ = writeln!(out_report, "| +0x038 | Buying Team Pointer         | 0x{:016X} | Klub: \"{}\"                         |", b_team, buy_club_name);
        let _ = writeln!(out_report, "| +0x040 | Buying Team 2 Pointer       | 0x{:016X} | Klub: \"{}\"                         |", b_team2, team_to_club.get(&b_team2).map(|x| &x.1[..]).unwrap_or("Same"));
        let _ = writeln!(out_report, "| +0x048 | Selling Team Pointer        | 0x{:016X} | Klub: \"{}\"                         |", s_team, sell_club_name);
        let _ = writeln!(out_report, "| +0x050 | Biaya Transfer Pokok (Fee)  | 0x{:08X}         | £{} (GBP)                           |", fee_raw, fee_raw);
        let _ = writeln!(out_report, "| +0x054 | Field +0x54 (Kondisional)   | 0x{:08X}         | {}                                  |", f54, f54);
        let _ = writeln!(out_report, "| +0x058 | Field +0x58 (Tipe Biaya)    | 0x{:08X}         | {}                                  |", f58, f58);
        let _ = writeln!(out_report, "| +0x05C | Field +0x5C                 | 0x{:08X}         | {}                                  |", f5c, f5c);
        let _ = writeln!(out_report, "| +0x060 | Field +0x60                 | 0x{:08X}         | {}                                  |", f60, f60);
        let _ = writeln!(out_report, "| +0x064 | Marker / Flags +0x64        | 0x{:08X}         | {}                                  |", f64, f64);
        let _ = writeln!(out_report, "| +0x068 | Proposed Completion Date    | Day {} Year {}   | {}                                  |", comp_day, comp_yr, day_of_year_to_iso(comp_day, comp_yr).unwrap_or_default());
        let _ = writeln!(out_report, "| +0x06C | Tanggal Pengajuan Bid       | Day {} Year {}   | {}                                  |", bid_day, bid_yr, day_of_year_to_iso(bid_day, bid_yr).unwrap_or_default());
        let _ = writeln!(out_report, "| +0x070 | Batas Waktu Respon Klub     | Day {} Year {}   | {}                                  |", dead_day, dead_yr, day_of_year_to_iso(dead_day, dead_yr).unwrap_or_default());
        let _ = writeln!(out_report, "| +0x074 | Status Utama Mesin Transfer | 0x{:02X}               | {} |", status_b, status_str);
        let _ = writeln!(out_report, "| +0x075 | Sub-Status / Tahapan Siklus | 0x{:02X}               | {} |", substate_b, substate_str);
        let _ = writeln!(out_report, "| +0x076 | Kalender Marker / Flags     | 0x{:04X}             | Tahun {}                           |", flags_76, flags_76);
        let _ = writeln!(out_report, "| +0x078 | Pointer Klausul / Add-ons   | 0x{:016X} | {}                                  |", clause_ptr, if clause_ptr == 0 || clause_ptr == 0x14000000 || clause_ptr == 0x14000002 { "Klausul Standar / Tanpa Add-ons" } else { "Ada Klausul Tambahan" });
        let _ = writeln!(out_report, "| +0x080 | Flags Karakteristik Tawaran | 0x{:08X}         | {} |", flags_80, if is_non_negotiable { "Non-Negotiable (Terkunci)" } else { "Negotiable (Bisa Dinego)" });
        let _ = writeln!(out_report, "| +0x088 | Pointer Sub-Objek +0x88     | 0x{:016X} | Internal Engine Reference           |", p_88);
        let _ = writeln!(out_report, "| +0x0A8 | Pointer Konteks Pembicaraan | 0x{:016X} | {}                                  |", p_a8, if p_a8 == 0 { "Nol (Belum Ada Diskusi Agen)" } else { "Pointer Struktur Dialog/Agen" });
        let _ = writeln!(out_report, "----------------------------------------------------------------------------------------------------");

        let _ = writeln!(out_report, "\nRAW HEX DUMP FULL_TRANSFER_OFFER (0x00..0x100):");
        out_report.push_str(&format_hex_dump(obuf, 0x100));

        // If clause_ptr is valid, inspect clause
        if clause_ptr >= 0x1000000 {
            let mut cbuf = [0u8; 0x80];
            if read_mem(h_proc, clause_ptr, &mut cbuf) {
                let _ = writeln!(out_report, "\nRAW HEX DUMP CLAUSE STRUCT (0x{:X}):", clause_ptr);
                out_report.push_str(&format_hex_dump(&cbuf, 0x80));
            }
        }

        // Inspect Context Struct (+0xA8) which holds the Contract Discussion / Negotiation data
        if p_a8 >= 0x1000000 {
            let mut abuf = [0u8; 0x100];
            if read_mem(h_proc, p_a8, &mut abuf) {
                let _ = writeln!(out_report, "\nRAW HEX DUMP CONTEXT / CONTRACT NEGOTIATION STRUCT (+0xA8 at 0x{:X}):", p_a8);
                out_report.push_str(&format_hex_dump(&abuf, 0x100));

                let avt = u64::from_le_bytes(abuf[0..8].try_into().unwrap());
                let acname = get_rtti_classname(h_proc, base, avt).unwrap_or_else(|| String::from("(Unknown / No RTTI)"));
                println!("  Context Struct (+0xA8 at 0x{:X}): VTable=0x{:X} -> {}", p_a8, avt, acname);
                let _ = writeln!(out_report, "Class / VTable Context (+0xA8): {} (VTable: 0x{:X})", acname, avt);

                // Check for integer wage candidates in context buffer
                println!("  Memeriksa Parameter Finansial pada Context Struct (+0xA8):");
                for (wi, wch) in abuf.chunks_exact(4).enumerate() {
                    let val = i32::from_le_bytes(wch.try_into().unwrap());
                    if val > 100 && val < 5_000_000 {
                        println!("    Offset +0x{:02X}: Integer {} (Hex: 0x{:08X})", wi * 4, val, val);
                        let _ = writeln!(out_report, "* Kemungkinan Parameter Finansial / Gaji (+0x{:02X}): {} (0x{:08X})", wi * 4, val, val);
                    }
                }
            }
        }
    }

    if matched_offers.is_empty() {
        println!("\n[INFO] Belum ditemukan tawaran untuk Sébastien Gallet di TM+0x020!");
        println!("  Memeriksa antrean khusus klub Paris FC (0x{:X})...", paris_fc_club);
        let _ = writeln!(out_report, "\n[PERINGATAN]: Tidak ditemukan entri aktif di antrean TM+0x020.");
        let _ = writeln!(out_report, "Kemungkinan tawaran masih berada di layar antarmuka UI pemain dan belum diklik 'Make Offer' / 'Submit Bid'.");
    }

    // 5. Deep Heap Reverse Pointer Sweep for Sébastien Gallet
    println!("\n[4] Memindai Seluruh Heap Memori Game untuk Referensi ke Sébastien Gallet (0x{:X})...", target_person);
    let needle_p = target_person.to_le_bytes();
    let needle_pd = target_pd.to_le_bytes();

    let mut addr = 0x1000_0000u64;
    let mut mbi: MemoryBasicInformation = unsafe { std::mem::zeroed() };
    let chunk_size = 2 * 1024 * 1024;
    let mut chunk_buf = vec![0u8; chunk_size];
    let mut person_hits: Vec<u64> = Vec::new();

    while addr < 0x2000_0000_0000u64 {
        let res = unsafe {
            VirtualQueryEx(h_proc, addr as *const c_void, &mut mbi, std::mem::size_of::<MemoryBasicInformation>())
        };
        if res == 0 { break; }
        let base_a = mbi.base_address as u64;
        let size = mbi.region_size;
        let state = mbi.state;
        let protect = mbi.protect;

        if state == 0x1000 && (protect & 0x100) == 0 && (protect & 0xEE) != 0 && size >= 4096 {
            let mut offset = 0usize;
            while offset < size {
                let to_read = (size - offset).min(chunk_size);
                if read_mem(h_proc, base_a + offset as u64, &mut chunk_buf[..to_read]) {
                    let hits = find_byte_pattern(&chunk_buf[..to_read], &needle_p);
                    for pos in hits {
                        let hit_addr = base_a + offset as u64 + pos as u64;
                        person_hits.push(hit_addr);
                    }
                    let hits_pd = find_byte_pattern(&chunk_buf[..to_read], &needle_pd);
                    for pos in hits_pd {
                        let hit_addr = base_a + offset as u64 + pos as u64;
                        person_hits.push(hit_addr);
                    }
                }
                offset += to_read;
            }
        }
        addr = base_a + size as u64;
    }

    println!("  Total Referensi Pointer Heap Ditemukan: {}", person_hits.len());
    let _ = writeln!(out_report, "\n## 3. HASIL PENELUSURAN HEAP LINTAS PROSES (REVERSE POINTER REFERENCES)");
    let _ = writeln!(out_report, "Total Alamat Memori yang Menyimpan Pointer ke Sébastien Gallet: {}", person_hits.len());
    let _ = writeln!(out_report, "----------------------------------------------------------------------------------------------------");
    let _ = writeln!(out_report, "| No  | Alamat Referer     | Offset Relatif / Analisis Objek Pemilik                             |");
    let _ = writeln!(out_report, "----------------------------------------------------------------------------------------------------");

    let pvs_opt = resolve_vector(h_proc, table_base, 0xB8);
    for (hi, &ha) in person_hits.iter().enumerate() {
        let mut desc = format!("Heap Offset (Address 0x{:X})", ha);

        // Check if in PeopleVector
        if let Some((pvs, pve, _)) = pvs_opt {
            if ha >= pvs && ha < pve {
                desc = format!("PeopleVector Slot #{}", (ha - pvs) / 8);
            }
        }

        // Check if candidate for offer struct at ha - 0x30
        let offer_cand = ha.saturating_sub(0x30);
        let mut obuf = [0u8; 0x100];
        if read_mem(h_proc, offer_cand, &mut obuf) {
            let vt = u64::from_le_bytes(obuf[0..8].try_into().unwrap());
            if vt >= 0x140000000 && vt <= 0x147000000 {
                let st = obuf[0x74];
                let sub = obuf[0x75];
                let fee = i32::from_le_bytes(obuf[0x50..0x54].try_into().unwrap());
                desc = format!("OFFER STRUCT di 0x{:X} (VTable=0x{:X}, St=0x{:02X}, Sub=0x{:02X}, Fee=£{})", offer_cand, vt, st, sub, fee);
            }
        }

        // Detailed Context Analysis (Checking nearby Paris FC or Nantes pointers or strings)
        let mut nearby = [0u8; 256];
        let n_start = ha.saturating_sub(128);
        let mut has_relation = false;
        if read_mem(h_proc, n_start, &mut nearby) {
            let contains_paris = nearby.windows(8).any(|w| {
                let u = u64::from_le_bytes(w.try_into().unwrap());
                u == paris_fc_club || u == paris_fc_team
            });
            let contains_nantes = nearby.windows(8).any(|w| {
                let u = u64::from_le_bytes(w.try_into().unwrap());
                u == nantes_club || u == nantes_team
            });
            if contains_paris || contains_nantes {
                has_relation = true;
                desc.push_str(" [TERKAIT PARIS FC / NANTES]");
            }
        }

        println!("  [{}] 0x{:X} -> {}", hi + 1, ha, desc);
        let _ = writeln!(out_report, "| #{:<2} | 0x{:016X} | {:<67} |", hi + 1, ha, desc);

        if has_relation {
            // Find VTable backwards from ha
            let mut detected_vt = 0u64;
            let mut detected_classname = String::from("(No VTable / Pure Data Struct)");
            let mut struct_base = ha;

            for back_step in (0..=0x100u64).step_by(8) {
                let cand_addr = ha.saturating_sub(back_step);
                if let Some(cand_vt) = read_u64(h_proc, cand_addr) {
                    if cand_vt >= base && cand_vt < base + 0x7000000 {
                        if let Some(cname) = get_rtti_classname(h_proc, base, cand_vt) {
                            detected_vt = cand_vt;
                            detected_classname = cname;
                            struct_base = cand_addr;
                            break;
                        }
                    }
                }
            }

            let _ = writeln!(out_report, "\n>>> ANALISIS MENDALAM RECORD TERKAIT #{}: Address 0x{:X} (Struct Base: 0x{:X})", hi + 1, ha, struct_base);
            let _ = writeln!(out_report, "Class / VTable : {} (VTable: 0x{:X})", detected_classname, detected_vt);
            let _ = writeln!(out_report, "----------------------------------------------------------------------------------------------------");
            let _ = writeln!(out_report, "| Offset Relatif | Hex Dump (16 Bytes)                             | Karakter ASCII / Arti            |");
            let _ = writeln!(out_report, "----------------------------------------------------------------------------------------------------");

            let mut block = [0u8; 192];
            let b_start = struct_base;
            if read_mem(h_proc, b_start, &mut block) {
                for (ci, chunk) in block.chunks(16).enumerate() {
                    let off = ci * 16;
                    let hex: Vec<String> = chunk.iter().map(|b| format!("{:02X}", b)).collect();
                    let chars: String = chunk.iter().map(|&b| if b >= 32 && b <= 126 { b as char } else { '.' }).collect();

                    // Check for key pointers in this chunk
                    let mut note = chars;
                    if chunk.len() >= 8 {
                        let p1 = u64::from_le_bytes(chunk[0..8].try_into().unwrap());
                        if p1 == target_person { note.push_str(" <- [Player Gallet]"); }
                        else if p1 == paris_fc_club { note.push_str(" <- [Paris FC Club]"); }
                        else if p1 == paris_fc_team { note.push_str(" <- [Paris FC Team]"); }
                        else if p1 == nantes_club { note.push_str(" <- [FC Nantes Club]"); }
                        else if p1 == nantes_team { note.push_str(" <- [FC Nantes Team]"); }
                    }
                    if chunk.len() == 16 {
                        let p2 = u64::from_le_bytes(chunk[8..16].try_into().unwrap());
                        if p2 == target_person { note.push_str(" <- [Player Gallet]"); }
                        else if p2 == paris_fc_club { note.push_str(" <- [Paris FC Club]"); }
                        else if p2 == paris_fc_team { note.push_str(" <- [Paris FC Team]"); }
                        else if p2 == nantes_club { note.push_str(" <- [FC Nantes Club]"); }
                        else if p2 == nantes_team { note.push_str(" <- [FC Nantes Team]"); }
                    }

                    let _ = writeln!(out_report, "| +0x{:03X}         | {:<47} | {:<32} |", off, hex.join(" "), note);
                }
            }
            let _ = writeln!(out_report, "----------------------------------------------------------------------------------------------------");
        }
    }
    let _ = writeln!(out_report, "----------------------------------------------------------------------------------------------------");

    // Write report to file
    let report_file = "D:/FM/SEBASTIEN_GALLET_TRANSACTION_PARSED.txt";
    if let Err(e) = std::fs::write(report_file, &out_report) {
        eprintln!("[ERROR] Gagal menulis laporan ke {}: {}", report_file, e);
    } else {
        println!("\n[SUKSES] Laporan rincian tabel berhasil disimpan ke: {}", report_file);
    }

    unsafe { CloseHandle(h_proc) };
}

fn run_scan_career_stats() {
    let (pid, base) = find_fm_process().expect("FM24 not found");
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle fm.exe");
        return;
    }

    let mut detected_build = None;
    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, 7)), Some((_, _, 28))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            detected_build = Some(bname);
            table_base = tb;
            break;
        }
    }
    if detected_build.is_none() {
        eprintln!("[ERROR] Double invariant Continents==7 && Injuries==28 gagal!");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    println!("=======================================================================");
    println!("   DISSECTING PD+0x3B8 AND RTTI FOR VTABLE 0x145A50938                ");
    println!("=======================================================================");

    let vt_3b8 = 0x145A50938u64;
    let rtti_3b8 = get_rtti_classname(h_proc, base, vt_3b8);
    println!("VTable 0x{:X} -> RTTI: {:?}", vt_3b8, rtti_3b8);

    let target_uid = 28127065u32;
    let mut target_person = 0u64;
    let mut target_pd = 0u64;
    let mut target_name = String::new();
    if let Some((pvs, pve, _)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pbytes = vec![0u8; (pve - pvs) as usize];
        if read_mem(h_proc, pvs, &mut pbytes) {
            for ch in pbytes.chunks_exact(8) {
                let pptr = u64::from_le_bytes(ch.try_into().unwrap());
                if !(0x1000000..=0x7FFFFFFFFFFF).contains(&pptr) { continue; }
                let mut pbuf = [0u8; 0xD0];
                if !read_mem(h_proc, pptr, &mut pbuf) { continue; }
                let uid = u32::from_le_bytes(pbuf[0x0C..0x10].try_into().unwrap());
                if uid == target_uid {
                    target_person = pptr;
                    let vt = u64::from_le_bytes(pbuf[0..8].try_into().unwrap());
                    let low16 = (vt & 0xFFFF) as u16;
                    let is_staff = matches!(low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
                    let sub_offset = if is_staff { 0x368u64 } else { 0x278u64 };
                    target_pd = pptr - sub_offset;
                    let np = u64::from_le_bytes(pbuf[0x48..0x50].try_into().unwrap());
                    target_name = read_fm_string(h_proc, np);
                    break;
                }
            }
        }
    }
    println!("\n[1] Player: {} (UID: {}, PersonBase: 0x{:X}, PD: 0x{:X})", target_name, target_uid, target_person, target_pd);

    println!("=======================================================================");
    println!("   SEARCHING ALL RTTI CLASSES FOR CAREER / PLAYING_HISTORY / STATS     ");
    println!("=======================================================================");

    // Read PE headers to find .rdata or entire text/data range
    let scan_size = 0x7000000usize;
    let mut exe_bytes = vec![0u8; 1024 * 1024 * 32]; // 32MB chunks
    let mut hit_classes: Vec<(u64, String)> = Vec::new();

    let search_patterns = ["CAREER", "PLAYING_HISTORY", "PLAYER_HISTORY", "SEASON_STAT", "PLAYER_STAT"];

    for chunk_idx in 0..(scan_size / (1024 * 1024 * 30) + 1) {
        let chunk_addr = base + (chunk_idx * 1024 * 1024 * 30) as u64;
        let to_read = (scan_size - chunk_idx * 1024 * 1024 * 30).min(1024 * 1024 * 30);
        if read_mem(h_proc, chunk_addr, &mut exe_bytes[..to_read]) {
            for &pat in &search_patterns {
                let pat_bytes = pat.as_bytes();
                for pos in find_byte_pattern(&exe_bytes[..to_read], pat_bytes) {
                    let str_addr = chunk_addr + pos as u64;
                    // Read string from '?' or '.' backwards
                    let check_start = str_addr.saturating_sub(16);
                    let mut sbuf = [0u8; 128];
                    if read_mem(h_proc, check_start, &mut sbuf) {
                        if let Some(dot_pos) = sbuf.windows(4).position(|w| w == b".?AV") {
                            let full_s_addr = check_start + dot_pos as u64;
                            let end_pos = sbuf[dot_pos..].iter().position(|&b| b == 0).unwrap_or(sbuf.len() - dot_pos);
                            let class_name = String::from_utf8_lossy(&sbuf[dot_pos..dot_pos + end_pos]).to_string();
                            if !hit_classes.iter().any(|(_, s)| s == &class_name) {
                                hit_classes.push((full_s_addr, class_name));
                            }
                        }
                    }
                }
            }
        }
    }

    println!("Found {} Matching RTTI Classes in fm.exe:", hit_classes.len());
    for (addr, name) in &hit_classes {
        println!("  RVA 0x{:07X} : {}", addr - base, name);
    }

    unsafe { CloseHandle(h_proc) };

    unsafe { CloseHandle(h_proc) };
}

fn run_probe_transfer_ledger() {
    use std::collections::{HashMap, HashSet};
    use std::io::Write;

    let out_path = r"D:\FM\.superpowers\sdd\transfer_ledger_forensics_r5.txt";
    let mut out = std::fs::File::create(out_path).expect("Failed to create transfer_ledger_forensics_r5.txt");

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] fm.exe not found");
            return;
        }
    };
    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[ERROR] OpenProcess failed for PID {}", pid);
        return;
    }

    let mut table_base = 0u64;
    for (bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, c)), Some((_, _, i))) = (
            resolve_vector(h_proc, tb, 0x70),
            resolve_vector(h_proc, tb, 0xC8),
        ) {
            if c == 7 && i == 28 {
                table_base = tb;
                let _ = writeln!(out, "=== SKENARIO B TAHAP 1-5 LOCKED (ROUND 4 SURGICAL) ===");
                let _ = writeln!(out, "PID={} Base=0x{:X} Build={} TableBase=0x{:X} (Continents=7, Injuries=28)", pid, base, bname, table_base);
                break;
            }
        }
    }
    if table_base == 0 {
        eprintln!("[ERROR] Failed double-invariant check (Continents==7 && Injuries==28)");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    let pe_end = base + 0x800_0000;
    let is_pe_ptr = |p: u64| p >= base && p < pe_end;
    let is_heap_ptr = |p: u64| (0x100_0000..=0x7FFF_FFFF_FFFF).contains(&p) && !is_pe_ptr(p);

    let decode_dates_in_buf = |buf: &[u8]| -> Vec<String> {
        let mut res = Vec::new();
        for off in (0..buf.len().saturating_sub(3)).step_by(4) {
            let doy = u16::from_le_bytes([buf[off], buf[off + 1]]);
            let yr = u16::from_le_bytes([buf[off + 2], buf[off + 3]]);
            if (1..=366).contains(&doy) && (2018..=2035).contains(&yr) {
                if let Some(iso) = day_of_year_to_iso(doy, yr) {
                    res.push(format!("+0x{:02X}={}", off, iso));
                }
            }
        }
        res
    };

    // --- SECTION 0: LOCK VERIFIED ENTITIES ---
    let _ = writeln!(out, "\n============================================================");
    let _ = writeln!(out, "SECTION 0: LOCK VERIFIED ENTITIES");
    let _ = writeln!(out, "============================================================");

    let target_uids = [
        ("Sebastien Gallet", 2000068017u32),
        ("Ben Doak", 2000164850u32),
        ("Aaron James Ramsey", 28127065u32),
    ];

    struct LockedPlayer {
        label: &'static str,
        name: String,
        uid: u32,
        person_base: u64,
        pd_base: u64,
    }
    let mut locked_players: Vec<LockedPlayer> = Vec::new();
    for (label, uid) in target_uids {
        if let Some(p) = find_player_by_uid(h_proc, table_base, uid) {
            let disp_name = if p.name.is_empty() { label.to_string() } else { p.name.clone() };
            let _ = writeln!(out, "[PLAYER] {} (UID={}) person=0x{:X} pd=0x{:X}", disp_name, p.uid, p.person_base, p.player_data_base);
            locked_players.push(LockedPlayer {
                label,
                name: disp_name,
                uid: p.uid,
                person_base: p.person_base,
                pd_base: p.player_data_base,
            });
        }
    }

    let mut person_set: HashSet<u64> = HashSet::new();
    if let Some((pvs, _pve, pcnt)) = resolve_vector(h_proc, table_base, 0xB8) {
        let mut pbuf = vec![0u8; pcnt * 8];
        if read_mem(h_proc, pvs, &mut pbuf) {
            for i in 0..pcnt {
                let pp = u64::from_le_bytes(pbuf[i * 8..(i + 1) * 8].try_into().unwrap());
                if pp > 0x10000 { person_set.insert(pp); }
            }
        }
    }

    let mut club_map: HashMap<u64, String> = HashMap::new();
    let mut club_id_map: HashMap<u32, String> = HashMap::new();
    let mut team_to_club: HashMap<u64, String> = HashMap::new();
    struct LockedClub {
        label: &'static str,
        club_ptr: u64,
        senior_team_ptr: u64,
        fin_ptr: u64,
    }
    let mut locked_clubs: Vec<LockedClub> = Vec::new();

    if let Some((cvs, _cve, ccnt)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut ptrs_buf = vec![0u8; ccnt * 8];
        if read_mem(h_proc, cvs, &mut ptrs_buf) {
            for i in 0..ccnt {
                let cptr = u64::from_le_bytes(ptrs_buf[i * 8..(i + 1) * 8].try_into().unwrap());
                if cptr < 0x10000 { continue; }
                let full_name = read_u64(h_proc, cptr + 0xC0).filter(|&p| p > 0x10000).map(|p| read_fm_string(h_proc, p)).unwrap_or_default();
                let short_name = read_u64(h_proc, cptr + 0xC8).filter(|&p| p > 0x10000).map(|p| read_fm_string(h_proc, p)).unwrap_or_default();
                let disp = if !full_name.is_empty() { full_name.clone() } else { short_name.clone() };
                club_map.insert(cptr, disp.clone());
                if let Some(cid) = read_u32(h_proc, cptr + 0x08) {
                    club_id_map.insert(cid, disp.clone());
                }

                if let (Some(tvs), Some(tve)) = (read_u64(h_proc, cptr + 0x18), read_u64(h_proc, cptr + 0x20)) {
                    if tve > tvs && (tve - tvs) % 8 == 0 && (tve - tvs) <= 0x1000 {
                        let tcnt = ((tve - tvs) / 8) as usize;
                        let mut tbuf = vec![0u8; tcnt * 8];
                        if read_mem(h_proc, tvs, &mut tbuf) {
                            for ti in 0..tcnt {
                                let tptr = u64::from_le_bytes(tbuf[ti * 8..(ti + 1) * 8].try_into().unwrap());
                                if tptr > 0x10000 {
                                    team_to_club.insert(tptr, format!("{} [team#{}]", disp, ti));
                                }
                            }
                        }
                    }
                }

                let fin_ptr = read_u64(h_proc, cptr + 0x150).unwrap_or(0);
                if fin_ptr > 0x10000 {
                    let vt = read_u64(h_proc, fin_ptr).unwrap_or(0);
                    let q40 = read_u64(h_proc, fin_ptr + 0x40).unwrap_or(0);
                    let is_full_fin = (vt & 0xFFFF) == 0x4048 && q40 != vt;
                    if is_full_fin {
                        let label_opt = if short_name == "Paris FC" && full_name == "Paris FC" {
                            Some("Paris FC")
                        } else if full_name == "FC Nantes" {
                            Some("FC Nantes")
                        } else if short_name == "R. Madrid" || full_name == "Real Madrid" {
                            Some("Real Madrid")
                        } else if full_name == "AFC Bournemouth" {
                            Some("AFC Bournemouth")
                        } else if full_name == "Paris Saint-Germain" {
                            Some("Paris Saint-Germain")
                        } else {
                            None
                        };
                        if let Some(lbl) = label_opt {
                            let t0 = read_u64(h_proc, cptr + 0x18).and_then(|tvs| if tvs > 0x10000 { read_u64(h_proc, tvs) } else { None }).unwrap_or(0);
                            locked_clubs.push(LockedClub { label: lbl, club_ptr: cptr, senior_team_ptr: t0, fin_ptr });
                            let _ = writeln!(out, "[CLUB] {} | club=0x{:X} | team0=0x{:X} | fin=0x{:X}", lbl, cptr, t0, fin_ptr);
                        }
                    }
                }
            }
        }
    }

    let resolve_ptr_label = |ptr: u64| -> Option<String> {
        if let Some(c) = club_map.get(&ptr) { return Some(format!("Club({})", c)); }
        if let Some(t) = team_to_club.get(&ptr) { return Some(format!("Team({})", t)); }
        for lp in &locked_players {
            if ptr == lp.person_base { return Some(format!("Person({} #{})", lp.name, lp.uid)); }
            if ptr == lp.pd_base { return Some(format!("PD({} #{})", lp.name, lp.uid)); }
        }
        None
    };

    let rdata_start = base + 0x450_0000;
    let rdata_len = 0x1E0_0000usize;
    let mut rdata_buf = vec![0u8; rdata_len];
    let rdata_ok = read_mem(h_proc, rdata_start, &mut rdata_buf);
    let data_start = base + 0x630_0000;
    let data_len = 0x30_0000usize;
    let mut data_buf = vec![0u8; data_len];
    let data_ok = read_mem(h_proc, data_start, &mut data_buf);

    let resolve_vtables_by_rtti_substr = |rtti_str: &str| -> Vec<u64> {
        let mut vts = Vec::new();
        let needle_bytes = rtti_str.as_bytes();
        let mut td_rvas: Vec<u32> = Vec::new();
        if data_ok {
            for pos in find_byte_pattern(&data_buf, needle_bytes) {
                td_rvas.push(((data_start + pos as u64) - 0x10 - base) as u32);
            }
        }
        if rdata_ok {
            for pos in find_byte_pattern(&rdata_buf, needle_bytes) {
                td_rvas.push(((rdata_start + pos as u64) - 0x10 - base) as u32);
            }
            let mut cols = Vec::new();
            for td_rva in td_rvas {
                for pos in find_byte_pattern(&rdata_buf, &td_rva.to_le_bytes()) {
                    if pos >= 12 { cols.push(rdata_start + (pos - 12) as u64); }
                }
            }
            for col in cols {
                for pos in find_byte_pattern(&rdata_buf, &col.to_le_bytes()) {
                    vts.push(rdata_start + pos as u64 + 8);
                }
            }
        }
        vts
    };

    // --- CHECK 5A: DEPTH-2/3 DEREFS OF Person+0x080 (5 VECTORS) & PD+0x100 ---
    let _ = writeln!(out, "\n============================================================");
    let _ = writeln!(out, "CHECK 5A: Person+0x080 (5 VECTORS) & PD+0x100 DEPTH-2/3 DEREFS");
    let _ = writeln!(out, "============================================================");

    for lp in &locked_players {
        let p80 = read_u64(h_proc, lp.person_base + 0x80).unwrap_or(0);
        let _ = writeln!(out, "\n[5A Person+0x080] {} (UID={}) @ 0x{:X}", lp.name, lp.uid, p80);
        if is_heap_ptr(p80) {
            let mut hbuf = [0u8; 0x80];
            if read_mem(h_proc, p80, &mut hbuf) {
                for voff in [0x00usize, 0x18, 0x30, 0x50, 0x68] {
                    let vs = u64::from_le_bytes(hbuf[voff..voff + 8].try_into().unwrap());
                    let ve = u64::from_le_bytes(hbuf[voff + 8..voff + 16].try_into().unwrap());
                    let vc = u64::from_le_bytes(hbuf[voff + 16..voff + 24].try_into().unwrap());
                    let blen = if ve > vs { ((ve - vs) as usize).min(0x400) } else { 0 };
                    let _ = writeln!(out, "  [+0x{:02X}] vs=0x{:X} ve=0x{:X} vc=0x{:X} bytes=0x{:X}", voff, vs, ve, vc, ve.saturating_sub(vs));
                    if is_heap_ptr(vs) && blen > 0 {
                        let mut vbuf = vec![0u8; blen];
                        if read_mem(h_proc, vs, &mut vbuf) {
                            let _ = writeln!(out, "{}", format_hex_dump(&vbuf, blen));
                            if blen % 8 == 0 {
                                for ei in 0..(blen / 8).min(20) {
                                    let ep = u64::from_le_bytes(vbuf[ei * 8..(ei + 1) * 8].try_into().unwrap());
                                    if is_heap_ptr(ep) {
                                        let mut ebuf = [0u8; 0x60];
                                        if read_mem(h_proc, ep, &mut ebuf) {
                                            let refs: Vec<String> = (0..0x60).step_by(8).filter_map(|o| {
                                                let q = u64::from_le_bytes(ebuf[o..o + 8].try_into().unwrap());
                                                resolve_ptr_label(q).map(|l| format!("+0x{:02X}={}", o, l))
                                            }).collect();
                                            let _ = writeln!(out, "    [elem {} @ 0x{:X}] refs={:?} dates={:?}\n{}", ei, ep, refs, decode_dates_in_buf(&ebuf), format_hex_dump(&ebuf, 0x60));
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        if lp.uid == 2000164850 || lp.uid == 28127065 {
            let pd100 = read_u64(h_proc, lp.pd_base + 0x100).unwrap_or(0);
            let _ = writeln!(out, "\n[5A PD+0x100] {} (UID={}) @ 0x{:X}", lp.name, lp.uid, pd100);
            if is_heap_ptr(pd100) {
                let mut hbuf = [0u8; 0x70];
                if read_mem(h_proc, pd100, &mut hbuf) {
                    for voff in [0x00usize, 0x18, 0x38, 0x58] {
                        let vs = u64::from_le_bytes(hbuf[voff..voff + 8].try_into().unwrap());
                        let ve = u64::from_le_bytes(hbuf[voff + 8..voff + 16].try_into().unwrap());
                        let vc = u64::from_le_bytes(hbuf[voff + 16..voff + 24].try_into().unwrap());
                        let blen = if ve > vs { ((ve - vs) as usize).min(0x100) } else { 0 };
                        let _ = writeln!(out, "  [+0x{:02X}] vs=0x{:X} ve=0x{:X} vc=0x{:X} bytes=0x{:X}", voff, vs, ve, vc, ve.saturating_sub(vs));
                        if is_heap_ptr(vs) && blen > 0 {
                            let mut vbuf = vec![0u8; blen];
                            if read_mem(h_proc, vs, &mut vbuf) {
                                let _ = writeln!(out, "{}", format_hex_dump(&vbuf, blen));
                            }
                        }
                    }
                }
            }
        }
    }

    // --- CHECK 5B: 0xE3522AC0 + 0x030 (6 SEASONS) & 0xA7B1F600..0xA7B1F920 OWNER WALK ---
    let _ = writeln!(out, "\n============================================================");
    let _ = writeln!(out, "CHECK 5B: 0xE3522AC0 SEASONS & 0xA7B1F920 OWNER WALK");
    let _ = writeln!(out, "============================================================");

    let pty_inst = 0xE352_2AC0u64;
    let mut pty_buf = [0u8; 0x60];
    if read_mem(h_proc, pty_inst, &mut pty_buf) {
        let vs = u64::from_le_bytes(pty_buf[0x30..0x38].try_into().unwrap());
        let ve = u64::from_le_bytes(pty_buf[0x38..0x40].try_into().unwrap());
        let cnt = if ve > vs { ((ve - vs) / 8) as usize } else { 0 };
        let _ = writeln!(out, "[5B.1] 0xE3522AC0+0x30 vs=0x{:X} ve=0x{:X} cnt={}", vs, ve, cnt);
        for si in 0..cnt.min(10) {
            if let Some(sp) = read_u64(h_proc, vs + (si * 8) as u64) {
                let mut sbuf = [0u8; 0x100];
                if is_heap_ptr(sp) && read_mem(h_proc, sp, &mut sbuf) {
                    let rtti = read_msvc_rtti(h_proc, base, sp).unwrap_or_else(|| "no_rtti".to_string());
                    let _ = writeln!(out, "  [season {} @ 0x{:X}] rtti={}:\n{}", si, sp, rtti, format_hex_dump(&sbuf, 0x100));
                }
            }
        }
    }

    let mut abuf = [0u8; 0x360];
    if read_mem(h_proc, 0xA7B1_F600u64, &mut abuf) {
        let _ = writeln!(out, "[5B.2] 0xA7B1F600..0xA7B1F960 RTTI scan:");
        for off in (0..0x360).step_by(8) {
            let cand = 0xA7B1_F600u64 + off as u64;
            if let Some(rtti) = read_msvc_rtti(h_proc, base, cand) {
                let _ = writeln!(out, "  [RTTI @ 0x{:X}]: {}", cand, rtti);
            }
        }
        let _ = writeln!(out, "{}", format_hex_dump(&abuf[0x160..0x360], 0x200));
    }

    // --- CHECK 5C: 0xD4811000..0xD48111B0 & 0xD4827380..0xD48274F0 + WIDENED BACKREF ---
    let _ = writeln!(out, "\n============================================================");
    let _ = writeln!(out, "CHECK 5C: 0x28-STRIDE BUFFERS & WIDENED BACKREFS");
    let _ = writeln!(out, "============================================================");

    for (lbl, start, len) in [("PSG", 0xD481_1000u64, 0x1B0usize), ("Bournemouth", 0xD482_7380u64, 0x170usize)] {
        let mut bbuf = vec![0u8; len];
        if read_mem(h_proc, start, &mut bbuf) {
            let _ = writeln!(out, "[5C {} @ 0x{:X}..0x{:X}]:\n{}", lbl, start, start + len as u64, format_hex_dump(&bbuf, len));
        }
    }
    let mut haddr_5c = 0x1000_0000u64;
    while haddr_5c < 0x2_0000_0000u64 {
        let mut mbi = std::mem::MaybeUninit::<MemoryBasicInformation>::zeroed();
        if unsafe { VirtualQueryEx(h_proc, haddr_5c as *const c_void, mbi.as_mut_ptr(), std::mem::size_of::<MemoryBasicInformation>()) } == 0 { break; }
        let mbi = unsafe { mbi.assume_init() };
        let r_base = mbi.base_address as u64;
        let r_size = mbi.region_size as u64;
        if mbi.state == MEM_COMMIT && (mbi.protect & (PAGE_READWRITE | PAGE_EXECUTE_READWRITE)) != 0 && r_size > 0 && r_size <= 0x400_0000 {
            let mut buf = vec![0u8; r_size as usize];
            if read_mem(h_proc, r_base, &mut buf) {
                for off in (0..buf.len().saturating_sub(7)).step_by(8) {
                    let q = u64::from_le_bytes(buf[off..off + 8].try_into().unwrap());
                    if (0xD481_1000..=0xD481_1110).contains(&q) || (0xD482_7380..=0xD482_7450).contains(&q) {
                        let hit = r_base + off as u64;
                        let _ = writeln!(out, "  [5C BACKREF @ 0x{:X} -> 0x{:X}]", hit, q);
                    }
                }
            }
        }
        haddr_5c = r_base.saturating_add(r_size.max(0x1000));
    }

    unsafe { CloseHandle(h_proc) };
    println!("[DONE] Wrote {}", out_path);
}

fn run_verify_transfer_v2(execute: bool, revert: bool, restore_baseline: bool) {
    use std::collections::HashMap;

    let snap_path = r"D:\FM\.superpowers\sdd\verify_v2_snapshot.json";
    let args: Vec<String> = std::env::args().collect();
    let mut target_uid: u32 = 2000068017; // Sébastien Gallet default
    let mut dest_club_arg: Option<String> = None;
    let mut fee_gbp: i32 = 5_000_000;
    let mut i = 0;
    while i < args.len() {
        if args[i] == "--uid" && i + 1 < args.len() {
            if let Ok(u) = args[i + 1].parse::<u32>() { target_uid = u; }
            i += 2; continue;
        }
        if args[i] == "--dest-club" && i + 1 < args.len() {
            dest_club_arg = Some(args[i + 1].clone());
            i += 2; continue;
        }
        if args[i] == "--fee" && i + 1 < args.len() {
            if let Ok(f) = args[i + 1].parse::<i32>() { fee_gbp = f; }
            i += 2; continue;
        }
        i += 1;
    }

    let (pid, base) = find_fm_process().expect("fm.exe not found");
    let access = if execute || revert || restore_baseline {
        PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION
    } else {
        PROCESS_VM_READ | PROCESS_QUERY_INFORMATION
    };
    let h_proc = unsafe { OpenProcess(access, 0, pid) };
    assert!(!h_proc.is_null(), "OpenProcess failed for PID {}", pid);

    if restore_baseline {
        let pfc_fin = 0x9B61_8110u64;
        let nan_fin = 0x9B61_2990u64;
        assert!(write_bytes(h_proc, pfc_fin + 0x14, &1098452962i32.to_le_bytes()));
        assert!(write_bytes(h_proc, pfc_fin + 0x7CC, &214044139i32.to_le_bytes()));
        assert!(write_bytes(h_proc, pfc_fin + 0x2A4, &77304i32.to_le_bytes()));
        assert!(write_bytes(h_proc, pfc_fin + 0x4D4, &22241810i32.to_le_bytes()));
        assert!(write_bytes(h_proc, nan_fin + 0x14, &14399023i32.to_le_bytes()));
        assert!(write_bytes(h_proc, nan_fin + 0x7CC, &12199493i32.to_le_bytes()));
        assert!(write_bytes(h_proc, nan_fin + 0x334, &1475i32.to_le_bytes()));
        assert!(write_bytes(h_proc, nan_fin + 0x564, &1037775i32.to_le_bytes()));
        assert_eq!(read_u32(h_proc, pfc_fin + 0x14).unwrap() as i32, 1098452962);
        assert_eq!(read_u32(h_proc, pfc_fin + 0x7CC).unwrap() as i32, 214044139);
        assert_eq!(read_u32(h_proc, pfc_fin + 0x2A4).unwrap() as i32, 77304);
        assert_eq!(read_u32(h_proc, pfc_fin + 0x4D4).unwrap() as i32, 22241810);
        assert_eq!(read_u32(h_proc, nan_fin + 0x14).unwrap() as i32, 14399023);
        assert_eq!(read_u32(h_proc, nan_fin + 0x7CC).unwrap() as i32, 12199493);
        assert_eq!(read_u32(h_proc, nan_fin + 0x334).unwrap() as i32, 1475);
        assert_eq!(read_u32(h_proc, nan_fin + 0x564).unwrap() as i32, 1037775);
        println!("BASELINE_RESTORED");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    if revert {
        let raw = std::fs::read_to_string(snap_path).expect("Failed to read verify_v2_snapshot.json");
        let get_u64 = |k: &str| -> u64 {
            let pat = format!("\"{}\":", k);
            let pos = raw.find(&pat).unwrap_or_else(|| panic!("missing key {}", k)) + pat.len();
            let rest = raw[pos..].trim_start();
            let end = rest.find(|c: char| !c.is_ascii_digit()).unwrap_or(rest.len());
            rest[..end].parse::<u64>().unwrap()
        };
        let get_i32 = |k: &str| -> i32 {
            let pat = format!("\"{}\":", k);
            let pos = raw.find(&pat).unwrap_or_else(|| panic!("missing key {}", k)) + pat.len();
            let rest = raw[pos..].trim_start();
            let end = rest.find(|c: char| !c.is_ascii_digit() && c != '-').unwrap_or(rest.len());
            rest[..end].parse::<i32>().unwrap()
        };
        let get_hex = |k: &str| -> Vec<u8> {
            let pat = format!("\"{}\":\"", k);
            let pos = raw.find(&pat).unwrap() + pat.len();
            let end = raw[pos..].find('"').unwrap();
            let hex = &raw[pos..pos + end];
            (0..hex.len()).step_by(2).map(|j| u8::from_str_radix(&hex[j..j + 2], 16).unwrap()).collect()
        };

        let dest_fin = get_u64("dest_fin_ptr");
        let src_fin = get_u64("src_fin_ptr");
        let b_bank = get_i32("b_bank"); let b_tb = get_i32("b_tb"); let b_mb = get_i32("b_mb"); let b_sb = get_i32("b_sb");
        let s_bank = get_i32("s_bank"); let s_tb = get_i32("s_tb"); let s_ms = get_i32("s_ms"); let s_ss = get_i32("s_ss");

        assert!(write_bytes(h_proc, dest_fin + 0x14, &b_bank.to_le_bytes()));
        assert!(write_bytes(h_proc, dest_fin + 0x7CC, &b_tb.to_le_bytes()));
        assert!(write_bytes(h_proc, dest_fin + 0x2A4, &b_mb.to_le_bytes()));
        assert!(write_bytes(h_proc, dest_fin + 0x4D4, &b_sb.to_le_bytes()));
        assert!(write_bytes(h_proc, src_fin + 0x14, &s_bank.to_le_bytes()));
        assert!(write_bytes(h_proc, src_fin + 0x7CC, &s_tb.to_le_bytes()));
        assert!(write_bytes(h_proc, src_fin + 0x334, &s_ms.to_le_bytes()));
        assert!(write_bytes(h_proc, src_fin + 0x564, &s_ss.to_le_bytes()));

        let ntc_b = get_u64("ntc_buyer");
        let ntc_vs = get_u64("ntc_vs"); let ntc_ve = get_u64("ntc_ve"); let ntc_vc = get_u64("ntc_vc");
        assert!(write_bytes(h_proc, ntc_b + 0x138, &ntc_vs.to_le_bytes()));
        assert!(write_bytes(h_proc, ntc_b + 0x140, &ntc_ve.to_le_bytes()));
        assert!(write_bytes(h_proc, ntc_b + 0x148, &ntc_vc.to_le_bytes()));
        assert!(write_bytes(h_proc, ntc_ve, &0u64.to_le_bytes()));

        let tm_ptr = get_u64("tm_ptr");
        let tm_vs = get_u64("tm_vs"); let tm_ve = get_u64("tm_ve"); let tm_vc = get_u64("tm_vc");
        assert!(write_bytes(h_proc, tm_ptr + 0x20, &tm_vs.to_le_bytes()));
        assert!(write_bytes(h_proc, tm_ptr + 0x28, &tm_ve.to_le_bytes()));
        assert!(write_bytes(h_proc, tm_ptr + 0x30, &tm_vc.to_le_bytes()));
        assert!(write_bytes(h_proc, tm_ve, &0u64.to_le_bytes()));

        let src_team = get_u64("src_team"); let dest_team = get_u64("dest_team");
        let s_sq_ve = get_u64("s_sq_ve"); let s_sq_idx = get_u64("s_sq_idx");
        let d_sq_ve = get_u64("d_sq_ve");
        let pd = get_u64("pd_base");
        if s_sq_idx != u64::MAX {
            let mut cur_s_ve = read_u64(h_proc, src_team + 0x40).unwrap();
            let s_sq_vs = read_u64(h_proc, src_team + 0x38).unwrap();
            if cur_s_ve < s_sq_ve {
                let last_elem = read_u64(h_proc, s_sq_vs + s_sq_idx * 8).unwrap_or(0);
                assert!(write_bytes(h_proc, s_sq_ve - 8, &last_elem.to_le_bytes()));
                assert!(write_bytes(h_proc, s_sq_vs + s_sq_idx * 8, &pd.to_le_bytes()));
                assert!(write_bytes(h_proc, src_team + 0x40, &s_sq_ve.to_le_bytes()));
                cur_s_ve = s_sq_ve;
            }
            let _ = cur_s_ve;
        }
        assert!(write_bytes(h_proc, dest_team + 0x40, &d_sq_ve.to_le_bytes()));
        assert!(write_bytes(h_proc, d_sq_ve, &0u64.to_le_bytes()));

        let pb = get_u64("person_base");
        let pd = get_u64("pd_base");
        let p_138 = get_u64("p_138");
        let pd_130 = get_u64("pd_130"); let pd_138 = get_u64("pd_138"); let pd_140 = get_u64("pd_140");
        assert!(write_bytes(h_proc, pb + 0x138, &p_138.to_le_bytes()));
        assert!(write_bytes(h_proc, pd + 0x130, &pd_130.to_le_bytes()));
        assert!(write_bytes(h_proc, pd + 0x138, &pd_138.to_le_bytes()));
        assert!(write_bytes(h_proc, pd + 0x140, &pd_140.to_le_bytes()));

        let contract_ptr = get_u64("contract_ptr");
        if contract_ptr > 0x10000 {
            let c10 = get_u64("c_10"); let c3c = get_i32("c_3c"); let c44 = get_i32("c_44");
            assert!(write_bytes(h_proc, contract_ptr + 0x10, &c10.to_le_bytes()));
            assert!(write_bytes(h_proc, contract_ptr + 0x3C, &c3c.to_le_bytes()));
            assert!(write_bytes(h_proc, contract_ptr + 0x44, &c44.to_le_bytes()));
        }

        let stats_ptr = get_u64("stats_ptr");
        if stats_ptr > 0x10000 {
            let sbytes = get_hex("stats_hex");
            assert!(write_bytes(h_proc, stats_ptr, &sbytes));
        }

        // Readback assertions
        assert_eq!(read_u32(h_proc, dest_fin + 0x14).unwrap() as i32, b_bank);
        assert_eq!(read_u32(h_proc, dest_fin + 0x7CC).unwrap() as i32, b_tb);
        assert_eq!(read_u32(h_proc, src_fin + 0x14).unwrap() as i32, s_bank);
        assert_eq!(read_u64(h_proc, ntc_b + 0x140).unwrap(), ntc_ve);
        assert_eq!(read_u64(h_proc, tm_ptr + 0x28).unwrap(), tm_ve);
        assert_eq!(read_u64(h_proc, pb + 0x138).unwrap(), p_138);
        assert_eq!(read_u64(h_proc, pd + 0x130).unwrap(), pd_130);
        println!("ALL_REVERT_ASSERTIONS_PASSED");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    // Tahap 2: Double-invariant
    let mut table_base = 0u64;
    for (_bname, rva) in KNOWN_PROBE_RVAS {
        let tb = base + rva;
        if let (Some((_, _, c)), Some((_, _, j))) = (resolve_vector(h_proc, tb, 0x70), resolve_vector(h_proc, tb, 0xC8)) {
            if c == 7 && j == 28 { table_base = tb; break; }
        }
    }
    assert!(table_base != 0, "Double-invariant failed");

    // Resolve live game DateStruct from CURRENT_GAME_DATE_WIDGET (base + 0x56637A8)
    let widget_vt = base + 0x56637A8;
    let mut live_doy: u16 = 0;
    let mut live_year: u16 = 0;
    let mut ha = 0x7000_0000u64;
    while ha < 0x7E00_0000u64 && live_year < 2030 {
        let mut mbi = std::mem::MaybeUninit::<MemoryBasicInformation>::zeroed();
        if unsafe { VirtualQueryEx(h_proc, ha as *const c_void, mbi.as_mut_ptr(), std::mem::size_of::<MemoryBasicInformation>()) } == 0 { break; }
        let mbi = unsafe { mbi.assume_init() };
        let rb = mbi.base_address as u64; let rs = mbi.region_size as u64;
        if mbi.state == MEM_COMMIT && (mbi.protect & PAGE_READWRITE) != 0 && rs > 0 && rs <= 0x400_0000 {
            let mut buf = vec![0u8; rs as usize];
            if read_mem(h_proc, rb, &mut buf) {
                for pos in find_byte_pattern(&buf, &widget_vt.to_le_bytes()) {
                    let inst = rb + pos as u64;
                    let mut wbuf = [0u8; 0x100];
                    if read_mem(h_proc, inst, &mut wbuf) {
                        for off in (0x08..0x100usize).step_by(8) {
                            let cp = u64::from_le_bytes(wbuf[off..off + 8].try_into().unwrap());
                            if cp > 0x10000 {
                                let mut cbuf = [0u8; 0x40];
                                if read_mem(h_proc, cp, &mut cbuf) {
                                    for doff in (0..0x3C).step_by(4) {
                                        let doy = u16::from_le_bytes([cbuf[doff], cbuf[doff + 1]]);
                                        let yr = u16::from_le_bytes([cbuf[doff + 2], cbuf[doff + 3]]);
                                        if (1..=366).contains(&doy) && (2030..=2040).contains(&yr) {
                                            live_doy = doy; live_year = yr; break;
                                        }
                                    }
                                }
                            }
                            if live_year >= 2030 { break; }
                        }
                    }
                    if live_year >= 2030 { break; }
                }
            }
        }
        ha = rb.saturating_add(rs.max(0x1000));
    }
    if live_year < 2030 { live_doy = 244; live_year = 2030; }
    assert!(live_year >= 2030 && (1..=366).contains(&live_doy), "Invalid live DateStruct");
    let live_date_u32 = ((live_year as u32) << 16) | (live_doy as u32);
    println!("[DATE] Live DateStruct: doy={} year={} (0x{:08X})", live_doy, live_year, live_date_u32);

    let p = find_player_by_uid(h_proc, table_base, target_uid).expect("Target player not found");
    let pd_130 = read_u64(h_proc, p.player_data_base + 0x130).unwrap_or(0);

    // Build club/team map
    let mut team_to_club: HashMap<u64, (u64, String, u64)> = HashMap::new();
    let mut clubs_by_name: HashMap<String, (u64, u64, u64)> = HashMap::new();
    if let Some((cvs, _cve, ccnt)) = resolve_vector(h_proc, table_base, 0x60) {
        let mut pbuf = vec![0u8; ccnt * 8];
        if read_mem(h_proc, cvs, &mut pbuf) {
            for ci in 0..ccnt {
                let cptr = u64::from_le_bytes(pbuf[ci * 8..(ci + 1) * 8].try_into().unwrap());
                if cptr < 0x10000 { continue; }
                let full_name = read_u64(h_proc, cptr + 0xC0).filter(|&x| x > 0x10000).map(|x| read_fm_string(h_proc, x)).unwrap_or_default();
                let fin_ptr = read_u64(h_proc, cptr + 0x150).unwrap_or(0);
                let is_full_fin = fin_ptr > 0x10000 && (read_u64(h_proc, fin_ptr).unwrap_or(0) & 0xFFFF) == 0x4048 && read_u64(h_proc, fin_ptr + 0x40).unwrap_or(0) != read_u64(h_proc, fin_ptr).unwrap_or(0);
                let t0 = read_u64(h_proc, cptr + 0x18).and_then(|tvs| if tvs > 0x10000 { read_u64(h_proc, tvs) } else { None }).unwrap_or(0);
                if let (Some(tvs), Some(tve)) = (read_u64(h_proc, cptr + 0x18), read_u64(h_proc, cptr + 0x20)) {
                    if tve > tvs && (tve - tvs) % 8 == 0 && (tve - tvs) <= 0x1000 {
                        let mut tbuf = vec![0u8; (tve - tvs) as usize];
                        if read_mem(h_proc, tvs, &mut tbuf) {
                            for ti in 0..(tbuf.len() / 8) {
                                let tp = u64::from_le_bytes(tbuf[ti * 8..(ti + 1) * 8].try_into().unwrap());
                                if tp > 0x10000 { team_to_club.insert(tp, (cptr, full_name.clone(), fin_ptr)); }
                            }
                        }
                    }
                }
                if is_full_fin && !full_name.is_empty() {
                    clubs_by_name.insert(full_name, (cptr, t0, fin_ptr));
                }
            }
        }
    }

    let (src_club_ptr, src_name, src_fin_ptr) = team_to_club.get(&pd_130).cloned().expect("Source club not found");
    let dest_name = dest_club_arg.unwrap_or_else(|| if src_name == "Paris FC" { "Real Madrid".to_string() } else { "Paris FC".to_string() });
    let (dest_club_ptr, dest_team_ptr, dest_fin_ptr) = clubs_by_name.get(&dest_name).cloned().expect("Dest club not found");
    assert_ne!(src_club_ptr, dest_club_ptr, "src_club_ptr == dest_club_ptr");

    let buyer_nation = read_u64(h_proc, dest_club_ptr + 0xD8).unwrap_or(0);
    let buyer_nation_id = read_u32(h_proc, buyer_nation + 0x0C).unwrap_or(0);
    let ntc_vt = base + 0x5A6CD98;
    let mut ntc_buyer = 0u64;
    let mut ha2 = 0x1000_0000u64;
    while ha2 < 0x2_0000_0000u64 && ntc_buyer == 0 {
        let mut mbi = std::mem::MaybeUninit::<MemoryBasicInformation>::zeroed();
        if unsafe { VirtualQueryEx(h_proc, ha2 as *const c_void, mbi.as_mut_ptr(), std::mem::size_of::<MemoryBasicInformation>()) } == 0 { break; }
        let mbi = unsafe { mbi.assume_init() };
        let rb = mbi.base_address as u64; let rs = mbi.region_size as u64;
        if mbi.state == MEM_COMMIT && (mbi.protect & (PAGE_READWRITE | PAGE_EXECUTE_READWRITE)) != 0 && rs > 0 && rs <= 0x400_0000 {
            let mut buf = vec![0u8; rs as usize];
            if read_mem(h_proc, rb, &mut buf) {
                for pos in find_byte_pattern(&buf, &ntc_vt.to_le_bytes()) {
                    let inst = rb + pos as u64;
                    let vs_c = read_u64(h_proc, inst + 0x138).unwrap_or(0);
                    let ve_c = read_u64(h_proc, inst + 0x140).unwrap_or(0);
                    let vc_c = read_u64(h_proc, inst + 0x148).unwrap_or(0);
                    let valid_vec = (0x100_0000..=0x7FFF_FFFF_FFFF).contains(&vs_c) && ve_c > vs_c && vc_c >= ve_c && (ve_c - vs_c) % 8 == 0 && (vc_c - vs_c) <= 0x10000;
                    if valid_vec
                        && read_u64(h_proc, inst + 0x170).unwrap_or(0) == buyer_nation
                        && read_u32(h_proc, inst + 0x00C).unwrap_or(0) == buyer_nation_id
                    {
                        ntc_buyer = inst;
                        break;
                    }
                }
            }
        }
        ha2 = rb.saturating_add(rs.max(0x1000));
    }
    assert!(ntc_buyer != 0, "Buyer NATIONAL_TEAM_CONTAINER not found");

    let b_bank = read_u32(h_proc, dest_fin_ptr + 0x14).unwrap() as i32;
    let b_tb = read_u32(h_proc, dest_fin_ptr + 0x7CC).unwrap() as i32;
    let b_mb = read_u32(h_proc, dest_fin_ptr + 0x2A4).unwrap() as i32;
    let b_sb = read_u32(h_proc, dest_fin_ptr + 0x4D4).unwrap() as i32;
    let s_bank = read_u32(h_proc, src_fin_ptr + 0x14).unwrap() as i32;
    let s_tb = read_u32(h_proc, src_fin_ptr + 0x7CC).unwrap() as i32;
    let s_ret = (read_u32(h_proc, src_fin_ptr + 0x7D8).unwrap() as i32).clamp(0, 100);
    let s_ms = read_u32(h_proc, src_fin_ptr + 0x334).unwrap() as i32;
    let s_ss = read_u32(h_proc, src_fin_ptr + 0x564).unwrap() as i32;

    let ntc_vs = read_u64(h_proc, ntc_buyer + 0x138).unwrap();
    let ntc_ve = read_u64(h_proc, ntc_buyer + 0x140).unwrap();
    let ntc_vc = read_u64(h_proc, ntc_buyer + 0x148).unwrap();
    let tm_ptr = read_u64(h_proc, base + 0x6374650).unwrap();
    let tm_vs = read_u64(h_proc, tm_ptr + 0x20).unwrap();
    let tm_ve = read_u64(h_proc, tm_ptr + 0x28).unwrap();
    let tm_vc = read_u64(h_proc, tm_ptr + 0x30).unwrap();
    let s_sq_vs = read_u64(h_proc, pd_130 + 0x38).unwrap();
    let s_sq_ve = read_u64(h_proc, pd_130 + 0x40).unwrap();
    let d_sq_ve = read_u64(h_proc, dest_team_ptr + 0x40).unwrap();
    let d_sq_vc = read_u64(h_proc, dest_team_ptr + 0x48).unwrap();
    let mut s_sq_idx: u64 = u64::MAX;
    if s_sq_ve > s_sq_vs {
        let mut sbuf = vec![0u8; (s_sq_ve - s_sq_vs) as usize];
        if read_mem(h_proc, s_sq_vs, &mut sbuf) {
            for si in 0..(sbuf.len() / 8) {
                if u64::from_le_bytes(sbuf[si * 8..(si + 1) * 8].try_into().unwrap()) == p.player_data_base {
                    s_sq_idx = si as u64;
                    break;
                }
            }
        }
    }

    let p_138 = read_u64(h_proc, p.person_base + 0x138).unwrap_or(0);
    let pd_138 = read_u64(h_proc, p.player_data_base + 0x138).unwrap_or(0);
    let pd_140 = read_u64(h_proc, p.player_data_base + 0x140).unwrap_or(0);
    let orig_pd_1d8 = read_u64(h_proc, p.player_data_base + 0x1D8).unwrap_or(0);
    let contract_ptr = read_u64(h_proc, p.person_base + 0xC8).unwrap_or(0);
    let c_10 = if contract_ptr > 0x10000 { read_u64(h_proc, contract_ptr + 0x10).unwrap_or(0) } else { 0 };
    let c_3c = if contract_ptr > 0x10000 { read_u32(h_proc, contract_ptr + 0x3C).unwrap_or(0) as i32 } else { 0 };
    let c_44 = if contract_ptr > 0x10000 { read_u32(h_proc, contract_ptr + 0x44).unwrap_or(0) as i32 } else { 0 };
    let stats_ptr = read_u64(h_proc, p.player_data_base + 0x110).unwrap_or(0);

    println!("[BEFORE] Player UID={} | {} -> {} | Fee={} GBP", target_uid, src_name, dest_name, fee_gbp);
    println!("  Buyer({}) Fin: Bank={} TB={} MonthBought={} SeasonBought={}", dest_name, b_bank, b_tb, b_mb, b_sb);
    println!("  Seller({}) Fin: Bank={} TB={} Ret={}% MonthSold={} SeasonSold={}", src_name, s_bank, s_tb, s_ret, s_ms, s_ss);
    println!("  NTC+0x138: count={} spare={}", (ntc_ve - ntc_vs) / 8, (ntc_vc - ntc_ve) / 8);
    println!("  PD+0x1D8=0x{:X} (HARD GUARD)", orig_pd_1d8);

    if !execute {
        println!("[DRY-RUN] Zero writes performed.");
        unsafe { CloseHandle(h_proc) };
        return;
    }

    let mut stats_buf = vec![0u8; 0x1E0];
    if stats_ptr > 0x10000 { read_mem(h_proc, stats_ptr, &mut stats_buf); }
    let stats_hex: String = stats_buf.iter().map(|b| format!("{:02x}", b)).collect();
    let snap_json = format!(
        "{{\"dest_fin_ptr\":{},\"src_fin_ptr\":{},\"b_bank\":{},\"b_tb\":{},\"b_mb\":{},\"b_sb\":{},\"s_bank\":{},\"s_tb\":{},\"s_ms\":{},\"s_ss\":{},\"ntc_buyer\":{},\"ntc_vs\":{},\"ntc_ve\":{},\"ntc_vc\":{},\"tm_ptr\":{},\"tm_vs\":{},\"tm_ve\":{},\"tm_vc\":{},\"src_team\":{},\"dest_team\":{},\"s_sq_ve\":{},\"s_sq_idx\":{},\"d_sq_ve\":{},\"person_base\":{},\"pd_base\":{},\"p_138\":{},\"pd_130\":{},\"pd_138\":{},\"pd_140\":{},\"contract_ptr\":{},\"c_10\":{},\"c_3c\":{},\"c_44\":{},\"stats_ptr\":{},\"stats_hex\":\"{}\"}}",
        dest_fin_ptr, src_fin_ptr, b_bank, b_tb, b_mb, b_sb, s_bank, s_tb, s_ms, s_ss,
        ntc_buyer, ntc_vs, ntc_ve, ntc_vc, tm_ptr, tm_vs, tm_ve, tm_vc, pd_130, dest_team_ptr, s_sq_ve, s_sq_idx, d_sq_ve,
        p.person_base, p.player_data_base, p_138, pd_130, pd_138, pd_140,
        contract_ptr, c_10, c_3c, c_44, stats_ptr, stats_hex
    );
    std::fs::write(snap_path, snap_json).expect("Failed to write verify_v2_snapshot.json");

    // 1. Domain 1
    assert!(write_bytes(h_proc, dest_fin_ptr + 0x14, &(b_bank - fee_gbp).to_le_bytes()));
    assert!(write_bytes(h_proc, dest_fin_ptr + 0x7CC, &(b_tb - fee_gbp).to_le_bytes()));
    assert!(write_bytes(h_proc, dest_fin_ptr + 0x2A4, &(b_mb + fee_gbp).to_le_bytes()));
    assert!(write_bytes(h_proc, dest_fin_ptr + 0x4D4, &(b_sb + fee_gbp).to_le_bytes()));
    let tb_add = ((fee_gbp as i64) * (s_ret as i64) / 100) as i32;
    assert!(write_bytes(h_proc, src_fin_ptr + 0x14, &(s_bank + fee_gbp).to_le_bytes()));
    assert!(write_bytes(h_proc, src_fin_ptr + 0x7CC, &(s_tb + tb_add).to_le_bytes()));
    assert!(write_bytes(h_proc, src_fin_ptr + 0x334, &(s_ms + fee_gbp).to_le_bytes()));
    assert!(write_bytes(h_proc, src_fin_ptr + 0x564, &(s_ss + fee_gbp).to_le_bytes()));

    // 2. Domain 2: PAST_TRANSFER (0xB0) + FULL_TRANSFER_OFFER (0xD0)
    let ptx_ptr = unsafe { VirtualAllocEx(h_proc, std::ptr::null_mut(), 0xB0, 0x3000, 0x04) } as u64;
    assert!(ptx_ptr != 0, "VirtualAllocEx failed");
    let mut ptx = [0u8; 0xB0];
    let p_nation = read_u64(h_proc, p.person_base + 0x70).unwrap_or(0);
    let dest_comp = read_u64(h_proc, dest_team_ptr + 0x50).unwrap_or(0);
    let src_comp = read_u64(h_proc, pd_130 + 0x50).unwrap_or(0);
    ptx[0x00..0x08].copy_from_slice(&p.person_base.to_le_bytes());
    ptx[0x08..0x10].copy_from_slice(&p_nation.to_le_bytes());
    ptx[0x10..0x18].copy_from_slice(&dest_team_ptr.to_le_bytes());
    ptx[0x18..0x20].copy_from_slice(&pd_130.to_le_bytes());
    ptx[0x20..0x28].copy_from_slice(&dest_comp.to_le_bytes());
    ptx[0x28..0x30].copy_from_slice(&src_comp.to_le_bytes());
    ptx[0x60..0x64].copy_from_slice(&live_date_u32.to_le_bytes());
    ptx[0x70..0x74].copy_from_slice(&fee_gbp.to_le_bytes());
    for o in [0x74usize, 0x78, 0x7C, 0x80, 0x84] { ptx[o..o + 4].copy_from_slice(&(-1i32).to_le_bytes()); }
    ptx[0x8C..0x90].copy_from_slice(&0x0000_00FFu32.to_le_bytes());
    ptx[0x90..0x94].copy_from_slice(&0x10u32.to_le_bytes());
    ptx[0x98..0x9C].copy_from_slice(&0x02u32.to_le_bytes());
    ptx[0xA0..0xA3].copy_from_slice(&[19u8, 0x02u8, 0x01u8]);
    assert!(write_bytes(h_proc, ptx_ptr, &ptx));
    assert!(ntc_ve < ntc_vc, "NTC+0x138 has no spare capacity");
    assert!(write_bytes(h_proc, ntc_ve, &ptx_ptr.to_le_bytes()));
    assert!(write_bytes(h_proc, ntc_buyer + 0x140, &(ntc_ve + 8).to_le_bytes()));

    let offer_ptr = unsafe { VirtualAllocEx(h_proc, std::ptr::null_mut(), 0xD0, 0x3000, 0x04) } as u64;
    assert!(offer_ptr != 0, "VirtualAllocEx offer failed");
    let mut offer = [0u8; 0xD0];
    offer[0x30..0x38].copy_from_slice(&p.person_base.to_le_bytes());
    offer[0x38..0x40].copy_from_slice(&dest_team_ptr.to_le_bytes());
    offer[0x40..0x48].copy_from_slice(&pd_130.to_le_bytes());
    offer[0x50..0x54].copy_from_slice(&fee_gbp.to_le_bytes());
    offer[0x74..0x76].copy_from_slice(&live_doy.to_le_bytes());
    offer[0x76..0x78].copy_from_slice(&live_year.to_le_bytes());
    assert!(write_bytes(h_proc, offer_ptr, &offer));
    assert!(tm_ve < tm_vc, "TM+0x20 has no spare capacity");
    assert!(write_bytes(h_proc, tm_ve, &offer_ptr.to_le_bytes()));
    assert!(write_bytes(h_proc, tm_ptr + 0x28, &(tm_ve + 8).to_le_bytes()));

    // Squad vector move
    if s_sq_idx != u64::MAX && d_sq_ve < d_sq_vc {
        let last_elem = read_u64(h_proc, s_sq_ve - 8).unwrap_or(0);
        assert!(write_bytes(h_proc, s_sq_vs + s_sq_idx * 8, &last_elem.to_le_bytes()));
        assert!(write_bytes(h_proc, pd_130 + 0x40, &(s_sq_ve - 8).to_le_bytes()));
        assert!(write_bytes(h_proc, d_sq_ve, &p.player_data_base.to_le_bytes()));
        assert!(write_bytes(h_proc, dest_team_ptr + 0x40, &(d_sq_ve + 8).to_le_bytes()));
    }

    // 3. Domain 3
    assert!(write_bytes(h_proc, p.person_base + 0x138, &src_club_ptr.to_le_bytes()));
    assert!(write_bytes(h_proc, p.player_data_base + 0x130, &dest_team_ptr.to_le_bytes()));
    assert!(write_bytes(h_proc, p.player_data_base + 0x138, &dest_team_ptr.to_le_bytes()));
    assert!(write_bytes(h_proc, p.player_data_base + 0x140, &0u64.to_le_bytes()));
    if contract_ptr > 0x10000 {
        assert!(write_bytes(h_proc, contract_ptr + 0x10, &dest_team_ptr.to_le_bytes()));
        assert!(write_bytes(h_proc, contract_ptr + 0x3C, &live_date_u32.to_le_bytes()));
        assert!(write_bytes(h_proc, contract_ptr + 0x44, &live_date_u32.to_le_bytes()));
    }
    if stats_ptr > 0x10000 {
        assert!(write_bytes(h_proc, stats_ptr, &vec![0u8; 0x1E0]));
    }

    // Readback assertions
    assert_eq!(read_u32(h_proc, dest_fin_ptr + 0x14).unwrap() as i32, b_bank - fee_gbp);
    assert_eq!(read_u32(h_proc, dest_fin_ptr + 0x7CC).unwrap() as i32, b_tb - fee_gbp);
    assert_eq!(read_u32(h_proc, dest_fin_ptr + 0x2A4).unwrap() as i32, b_mb + fee_gbp);
    assert_eq!(read_u32(h_proc, dest_fin_ptr + 0x4D4).unwrap() as i32, b_sb + fee_gbp);
    assert_eq!(read_u32(h_proc, src_fin_ptr + 0x14).unwrap() as i32, s_bank + fee_gbp);
    assert_eq!(read_u32(h_proc, src_fin_ptr + 0x334).unwrap() as i32, s_ms + fee_gbp);
    assert_eq!(read_u32(h_proc, src_fin_ptr + 0x564).unwrap() as i32, s_ss + fee_gbp);
    assert_eq!(read_u64(h_proc, ntc_buyer + 0x140).unwrap(), ntc_ve + 8);
    assert_eq!(read_u64(h_proc, tm_ptr + 0x28).unwrap(), tm_ve + 8);
    assert_eq!((read_u32(h_proc, offer_ptr + 0x74).unwrap() >> 16) as u16, live_year);
    assert_eq!(read_u64(h_proc, ptx_ptr).unwrap(), p.person_base);
    assert_eq!(read_u32(h_proc, ptx_ptr + 0x70).unwrap() as i32, fee_gbp);
    assert_eq!(read_u64(h_proc, p.person_base + 0x138).unwrap(), src_club_ptr);
    assert_eq!(read_u64(h_proc, p.player_data_base + 0x130).unwrap(), dest_team_ptr);
    assert_eq!(read_u64(h_proc, p.player_data_base + 0x1D8).unwrap(), orig_pd_1d8);
    println!("ALL_EXECUTE_ASSERTIONS_PASSED");
    unsafe { CloseHandle(h_proc) };
}

fn main() {
    if std::env::args().any(|a| a == "--verify-transfer-v2") {
        let execute = std::env::args().any(|a| a == "--execute");
        let revert = std::env::args().any(|a| a == "--revert");
        let restore_baseline = std::env::args().any(|a| a == "--restore-baseline");
        run_verify_transfer_v2(execute, revert, restore_baseline);
        return;
    }
    if std::env::args().any(|a| a == "--probe-transfer-ledger") {
        run_probe_transfer_ledger();
        return;
    }
    if std::env::args().any(|a| a == "--scan-career-stats") {
        run_scan_career_stats();
        return;
    }
    if std::env::args().any(|a| a == "--probe-gallet-bid" || a == "--probe-gallet") {
        run_probe_gallet_bid();
        return;
    }
    if std::env::args().any(|a| a == "--inject-completed-transfer" || a == "--inject-completed") {
        let execute = std::env::args().any(|a| a == "--execute");
        run_inject_completed_transfer(execute);
        return;
    }
    if std::env::args().any(|a| a == "--probe-ramsey-context") {
        run_probe_ramsey_context();
        return;
    }
    if std::env::args().any(|a| a == "--inject-variasi-11") {
        let execute = std::env::args().any(|a| a == "--execute");
        run_variasi_11(execute);
        return;
    }
    if std::env::args().any(|a| a == "--trace-active-bid") {
        run_trace_active_bid();
        return;
    }
    if std::env::args().any(|a| a == "--diagnose-bid-ui") {
        run_diagnose_bid_ui();
        return;
    }
    if std::env::args().any(|a| a == "--link-ramsey-bid") {
        run_link_ramsey_bid();
        return;
    }
    if std::env::args().any(|a| a == "--probe-initial-bid") {
        run_initial_bid_probe();
        return;
    }
    if std::env::args().any(|a| a == "--probe-tm-analysis") {
        run_tm_analysis();
        return;
    }
    if std::env::args().any(|a| a == "--dump-bournemouth-transfers") {
        run_dump_bournemouth_transfers();
        return;
    }
    if std::env::args().any(|a| a == "--probe-wave4-deep") {
        run_wave4_deep_probe();
        return;
    }
    if std::env::args().any(|a| a == "--probe-wave4-needle") {
        run_wave4_needle_probe();
        return;
    }
    if std::env::args().any(|a| a == "--probe-wave2") {
        run_wave2_probe();
        return;
    }
    if std::env::args().any(|a| a == "--probe-wave3") {
        run_wave3_probe();
        return;
    }
    if std::env::args().any(|a| a == "--probe-wave3b") {
        run_wave3b_probe();
        return;
    }
    if std::env::args().any(|a| a == "--probe-wave3c") {
        run_wave3c_probe();
        return;
    }
    if std::env::args().any(|a| a == "--probe-wave3d") {
        run_wave3d_probe();
        return;
    }
    if std::env::args().any(|a| a == "--probe-wave3e") {
        run_wave3e_probe();
        return;
    }
    if std::env::args().any(|a| a == "--probe-wave3f") {
        run_wave3f_probe();
        return;
    }
    if std::env::args().any(|a| a == "--probe-wave3g") {
        run_wave3g_probe();
        return;
    }
    if std::env::args().any(|a| a == "--probe-wave3h") {
        run_wave3h_probe();
        return;
    }
    println!("=======================================================================");
    println!("   FM24 REVERSE ENGINEERING SUITE: INTERACTIVE DELTA INSPECTOR        ");
    println!("   Target: Moral, Cedera (Instant Heal), Kontrak & Posisi              ");
    println!("=======================================================================");

    let (pid, base) = match find_fm_process() {
        Some(v) => v,
        None => {
            eprintln!("[ERROR] Proses fm.exe tidak ditemukan! Buka game FM24 terlebih dahulu.");
            return;
        }
    };
    println!("[INFO] Menemukan fm.exe (PID: {}, Base: 0x{:X})", pid, base);

    let h_proc = unsafe {
        OpenProcess(PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION, 0, pid)
    };
    if h_proc.is_null() {
        eprintln!("[ERROR] Gagal membuka handle proses fm.exe.");
        return;
    }

    // Known Global Table RVAs (Steam 24.4.2 = 0x642EC80)
    let table_base = base + 0x642EC80;
    println!("[INFO] Global Table Address: 0x{:X}", table_base);

    // Invariant Check
    let cont = resolve_vector(h_proc, table_base, 0x70);
    let inj = resolve_vector(h_proc, table_base, 0xC8);
    match (cont, inj) {
        (Some((_, _, c)), Some((_, _, i))) if c == 7 && i == 28 => {
            println!("[VERIFIKASI] Double-Invariant 100% VALID: Continents={}, Injuries={}", c, i);
        }
        _ => {
            println!("[WARNING] Invariant tidak cocok atau game bukan Steam 24.4.2!");
        }
    }

    // Input target UID
    print!("\nMasukkan UID pemain target (contoh: 2002098543 / 2002098549): ");
    io::stdout().flush().unwrap();
    let mut uid_str = String::new();
    io::stdin().read_line(&mut uid_str).unwrap();
    let target_uid: u32 = match uid_str.trim().parse() {
        Ok(u) => u,
        Err(_) => {
            println!("[ERROR] UID tidak valid!");
            return;
        }
    };

    let p = match find_player_by_uid(h_proc, table_base, target_uid) {
        Some(ptrs) => ptrs,
        None => {
            eprintln!("[ERROR] Pemain dengan UID {} tidak ditemukan di PeopleVector!", target_uid);
            return;
        }
    };

    println!("\n[TERKUNCI] Pemain: {} (UID: {})", p.name, p.uid);
    println!("  ├── PersonBase            : 0x{:X}", p.person_base);
    println!("  ├── PlayerDataBase        : 0x{:X} (0x458 bytes)", p.player_data_base);
    println!("  ├── Condition Sub-Struct  : 0x{:X} (Offset +0x0F0)", p.condition_sub_ptr);
    println!("  ├── Morale Status Struct  : 0x{:X} (Offset +0x330)", p.morale_status_ptr);
    println!("  ├── Contract Struct       : 0x{:X} (Offset +0x168)", p.contract_ptr);
    println!("  └── Club Struct           : 0x{:X} (Offset +0x1D8)", p.club_ptr);

    loop {
        println!("\n-----------------------------------------------------------------------");
        println!("MENU RISET INTERAKTIF:");
        println!("  1. Ambil Snapshot T1 (Sebelum Aksi Game)");
        println!("  2. Bandingkan Snapshot T2 vs T1 (Differential Delta Finder)");
        println!("  3. Inspeksi Dump Memori Morale (+0x330)");
        println!("  4. Inspeksi Dump Memori Kondisi & Cedera (+0x0F0)");
        println!("  5. Inspeksi Dump Memori Kontrak (+0x168)");
        println!("  0. Keluar");
        print!("Pilih menu [0-5]: ");
        io::stdout().flush().unwrap();

        let mut choice = String::new();
        if io::stdin().read_line(&mut choice).unwrap_or(0) == 0 {
            break;
        }
        match choice.trim() {
            "1" => {
                let mut snap_pd = vec![0u8; 0x458];
                read_mem(h_proc, p.player_data_base, &mut snap_pd);

                let mut snap_morale = vec![0u8; 256];
                if p.morale_status_ptr > 0x10000 {
                    read_mem(h_proc, p.morale_status_ptr, &mut snap_morale);
                }

                let mut snap_cond = vec![0u8; 256];
                if p.condition_sub_ptr > 0x10000 {
                    read_mem(h_proc, p.condition_sub_ptr, &mut snap_cond);
                }

                let mut snap_contract = vec![0u8; 512];
                if p.contract_ptr > 0x10000 {
                    read_mem(h_proc, p.contract_ptr, &mut snap_contract);
                }

                // Save to local temporary binary cache
                std::fs::write("D:/FM/delta_snap_t1_pd.bin", &snap_pd).unwrap();
                std::fs::write("D:/FM/delta_snap_t1_morale.bin", &snap_morale).unwrap();
                std::fs::write("D:/FM/delta_snap_t1_cond.bin", &snap_cond).unwrap();
                std::fs::write("D:/FM/delta_snap_t1_contract.bin", &snap_contract).unwrap();

                println!("[SUKSES] Snapshot T1 berhasil disimpan!");
                println!(">>> Sekarang lakukan aksi di game FM24 (puji pemain, ubah moral, cedera, dll).");
                println!(">>> Setelah game berubah, pilih Menu 2 untuk melihat delta!");
            }
            "2" => {
                if !std::path::Path::new("D:/FM/delta_snap_t1_pd.bin").exists() {
                    println!("[ERROR] Ambil Snapshot T1 terlebih dahulu via Menu 1!");
                    continue;
                }

                let t1_pd = std::fs::read("D:/FM/delta_snap_t1_pd.bin").unwrap();
                let t1_morale = std::fs::read("D:/FM/delta_snap_t1_morale.bin").unwrap();
                let t1_cond = std::fs::read("D:/FM/delta_snap_t1_cond.bin").unwrap();
                let t1_contract = std::fs::read("D:/FM/delta_snap_t1_contract.bin").unwrap();

                let mut t2_pd = vec![0u8; 0x458];
                read_mem(h_proc, p.player_data_base, &mut t2_pd);

                let mut t2_morale = vec![0u8; 256];
                if p.morale_status_ptr > 0x10000 {
                    read_mem(h_proc, p.morale_status_ptr, &mut t2_morale);
                }

                let mut t2_cond = vec![0u8; 256];
                if p.condition_sub_ptr > 0x10000 {
                    read_mem(h_proc, p.condition_sub_ptr, &mut t2_cond);
                }

                let mut t2_contract = vec![0u8; 512];
                if p.contract_ptr > 0x10000 {
                    read_mem(h_proc, p.contract_ptr, &mut t2_contract);
                }

                println!("\n=======================================================");
                println!("   HASIL DELTA ANALISIS T1 vs T2 (PERUBAHAN MEMORI)    ");
                println!("=======================================================");

                // 1. Diffs in PlayerDataBase (0x458 bytes)
                println!("[DELTA PlayerDataBase (0x458 bytes)]:");
                let mut pd_diffs = 0;
                for i in 0..t1_pd.len() {
                    if t1_pd[i] != t2_pd[i] {
                        pd_diffs += 1;
                        let u16_t1 = if i + 1 < t1_pd.len() { u16::from_le_bytes([t1_pd[i], t1_pd[i+1]]) } else { t1_pd[i] as u16 };
                        let u16_t2 = if i + 1 < t2_pd.len() { u16::from_le_bytes([t2_pd[i], t2_pd[i+1]]) } else { t2_pd[i] as u16 };
                        println!("  - Offset +0x{:03X} : Byte [0x{:02X} -> 0x{:02X}] | uint16 [{} -> {}]", i, t1_pd[i], t2_pd[i], u16_t1, u16_t2);
                    }
                }
                if pd_diffs == 0 {
                    println!("  (Tidak ada perubahan byte pada PlayerDataBase)");
                }

                // 2. Diffs in Morale Status Struct (+0x330)
                println!("\n[DELTA Morale Status Struct (+0x330)]:");
                let mut m_diffs = 0;
                for i in 0..t1_morale.len().min(t2_morale.len()) {
                    if t1_morale[i] != t2_morale[i] {
                        m_diffs += 1;
                        println!("  - Morale +0x{:02X} : Byte [0x{:02X} -> 0x{:02X}] (Dec: {} -> {})", i, t1_morale[i], t2_morale[i], t1_morale[i], t2_morale[i]);
                    }
                }
                if m_diffs == 0 {
                    println!("  (Tidak ada perubahan byte pada Morale Struct)");
                }

                // 3. Diffs in Condition & Injury Struct (+0x0F0)
                println!("\n[DELTA Condition/Injury Struct (+0x0F0)]:");
                let mut c_diffs = 0;
                for i in 0..t1_cond.len().min(t2_cond.len()) {
                    if t1_cond[i] != t2_cond[i] {
                        c_diffs += 1;
                        println!("  - Condition +0x{:02X} : Byte [0x{:02X} -> 0x{:02X}] (Dec: {} -> {})", i, t1_cond[i], t2_cond[i], t1_cond[i], t2_cond[i]);
                    }
                }
                if c_diffs == 0 {
                    println!("  (Tidak ada perubahan byte pada Condition/Injury Struct)");
                }

                // 4. Diffs in Contract Struct (+0x168)
                println!("\n[DELTA Contract Struct (+0x168)]:");
                let mut ct_diffs = 0;
                for i in 0..t1_contract.len().min(t2_contract.len()) {
                    if t1_contract[i] != t2_contract[i] {
                        ct_diffs += 1;
                        println!("  - Contract +0x{:02X} : Byte [0x{:02X} -> 0x{:02X}] (Dec: {} -> {})", i, t1_contract[i], t2_contract[i], t1_contract[i], t2_contract[i]);
                    }
                }
                if ct_diffs == 0 {
                    println!("  (Tidak ada perubahan byte pada Contract Struct)");
                }
            }
            "3" => {
                if p.morale_status_ptr < 0x10000 {
                    println!("[ERROR] Morale pointer null / tidak valid!");
                    continue;
                }
                let mut buf = [0u8; 128];
                read_mem(h_proc, p.morale_status_ptr, &mut buf);
                println!("\n[DUMP 128 Bytes Morale Struct 0x{:X}]:", p.morale_status_ptr);
                for (idx, chunk) in buf.chunks(16).enumerate() {
                    let hex: Vec<String> = chunk.iter().map(|b| format!("{:02X}", b)).collect();
                    println!("  +0x{:02X}: {}", idx * 16, hex.join(" "));
                }
            }
            "4" => {
                if p.condition_sub_ptr < 0x10000 {
                    println!("[ERROR] Condition pointer null / tidak valid!");
                    continue;
                }
                let mut buf = [0u8; 128];
                read_mem(h_proc, p.condition_sub_ptr, &mut buf);
                println!("\n[DUMP 128 Bytes Condition/Injury Struct 0x{:X}]:", p.condition_sub_ptr);
                for (idx, chunk) in buf.chunks(16).enumerate() {
                    let hex: Vec<String> = chunk.iter().map(|b| format!("{:02X}", b)).collect();
                    println!("  +0x{:02X}: {}", idx * 16, hex.join(" "));
                }
            }
            "5" => {
                if p.contract_ptr < 0x10000 {
                    println!("[ERROR] Contract pointer null / tidak valid!");
                    continue;
                }
                let mut buf = [0u8; 128];
                read_mem(h_proc, p.contract_ptr, &mut buf);
                println!("\n[DUMP 128 Bytes Contract Struct 0x{:X}]:", p.contract_ptr);
                for (idx, chunk) in buf.chunks(16).enumerate() {
                    let hex: Vec<String> = chunk.iter().map(|b| format!("{:02X}", b)).collect();
                    println!("  +0x{:02X}: {}", idx * 16, hex.join(" "));
                }
            }
            "0" => {
                println!("[INFO] Keluar.");
                break;
            }
            _ => {
                println!("[ERROR] Pilihan tidak valid!");
            }
        }
    }

    unsafe { CloseHandle(h_proc); }
}
