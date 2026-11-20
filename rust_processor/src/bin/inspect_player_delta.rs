use std::collections::{BTreeMap, HashSet};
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

fn main() {
    if std::env::args().any(|a| a == "--probe-wave2") {
        run_wave2_probe();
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
