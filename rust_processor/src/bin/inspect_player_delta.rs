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

fn main() {
    if std::env::args().any(|a| a == "--probe-wave2") {
        run_wave2_probe();
        return;
    }
    if std::env::args().any(|a| a == "--probe-wave3") {
        run_wave3_probe();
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
