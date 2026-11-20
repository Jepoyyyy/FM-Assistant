use std::ffi::c_void;
use std::sync::{Mutex, OnceLock};
use super::driver::ProcessHandle;
use super::types::ProcessStatus;

static HUMAN_CLUB_CACHE: OnceLock<Mutex<Option<(u32, String, u32, String)>>> = OnceLock::new();

const TH32CS_SNAPPROCESS: u32 = 0x00000002;
const TH32CS_SNAPMODULE: u32 = 0x00000008;
const TH32CS_SNAPMODULE32: u32 = 0x00000010;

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
    fn CloseHandle(hObject: *mut c_void) -> i32;
}

pub struct BuildSpec {
    pub version: &'static str,
    pub global_table_rva: u64,
}

pub const KNOWN_BUILDS: &[BuildSpec] = &[
    BuildSpec { version: "24.4.2 / 24.4.1 (Steam)", global_table_rva: 0x642ec80 },
    BuildSpec { version: "24.4.1 (Epic)", global_table_rva: 0x6458720 },
    BuildSpec { version: "24.4.1 (GamePass)", global_table_rva: 0x63c8a60 },
    BuildSpec { version: "24.2.0 (Steam)", global_table_rva: 0x642cc70 },
    BuildSpec { version: "24.3.0 (Steam)", global_table_rva: 0x642ec80 },
];

pub fn find_fm_process() -> Option<(u32, u64)> {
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
        let mut base_addr = 0x140000000u64;
        if Module32FirstW(msnap, &mut me) != 0 {
            loop {
                let len = me.sz_module.iter().position(|&c| c == 0).unwrap_or(256);
                let name = String::from_utf16_lossy(&me.sz_module[..len]);
                if name.eq_ignore_ascii_case("fm.exe") {
                    base_addr = me.mod_base_addr as u64;
                    break;
                }
                if Module32NextW(msnap, &mut me) == 0 {
                    break;
                }
            }
        }
        CloseHandle(msnap);
        Some((target_pid, base_addr))
    }
}

pub fn resolve_global_vector(driver: &ProcessHandle, table_base: u64, offset: u64) -> Option<(u64, u64, usize)> {
    let ptr1 = driver.read_u64(table_base.wrapping_add(offset))?;
    if ptr1 < 0x10000 || ptr1 > 0x7FFFFFFFFFFF {
        return None;
    }
    let vec_addr = driver.read_u64(ptr1.wrapping_add(0x80))?;
    if vec_addr < 0x10000 || vec_addr > 0x7FFFFFFFFFFF {
        return None;
    }
    let v_start = driver.read_u64(vec_addr)?;
    let v_end = driver.read_u64(vec_addr.wrapping_add(8))?;
    if v_end < v_start || (v_end - v_start) % 8 != 0 {
        return None;
    }
    let count = ((v_end - v_start) / 8) as usize;
    Some((v_start, v_end, count))
}

pub fn is_invariant_valid(continents: usize, injuries: usize) -> bool {
    continents == 7 && injuries == 28
}

pub fn verify_invariants(driver: &ProcessHandle, table_base: u64) -> bool {
    let cont = resolve_global_vector(driver, table_base, 0x70);
    let inj = resolve_global_vector(driver, table_base, 0xC8);
    match (cont, inj) {
        (Some((_, _, c)), Some((_, _, i))) => is_invariant_valid(c, i),
        _ => false,
    }
}

pub fn resolve_active_human_club(driver: &ProcessHandle, table_base: u64) -> Option<(String, u32, String)> {
    let (v_start, _v_end, count) = resolve_global_vector(driver, table_base, 0xB8)?;
    if count == 0 { return None; }

    let chunk_size = 4000;
    let mut current_end = count;

    while current_end > 0 {
        let chunk_count = current_end.min(chunk_size);
        let start_idx = current_end - chunk_count;
        let read_bytes = chunk_count * 8;
        let buf = match driver.read_bytes(v_start + (start_idx as u64 * 8), read_bytes) {
            Some(b) => b,
            None => {
                current_end = start_idx;
                continue;
            }
        };

        for i in (0..chunk_count).rev() {
            let offset = i * 8;
            if offset + 8 > buf.len() { continue; }
            let person_ptr = u64::from_le_bytes([
                buf[offset], buf[offset+1], buf[offset+2], buf[offset+3],
                buf[offset+4], buf[offset+5], buf[offset+6], buf[offset+7]
            ]);
            if person_ptr < 0x1000000 || person_ptr > 0x7FFFFFFFFFFF {
                continue;
            }
            let vt = match driver.read_u64(person_ptr) {
                Some(v) => v,
                None => continue,
            };
            let low16 = (vt & 0xFFFF) as u16;
            let low16_rel = ((vt.wrapping_sub(0x140000000)) & 0xFFFF) as u16;

            // Official / Human Manager VTable (matches type 9)
            if matches!(low16, 0xA388 | 0xA368 | 0x8318 | 0xF6F8 | 0x61E8 | 0x0A88)
                || matches!(low16_rel, 0xA388 | 0xA368 | 0x8318 | 0xF6F8 | 0x61E8 | 0x0A88)
            {
                let p_buf = match driver.read_bytes(person_ptr, 0x16C) {
                    Some(b) => b,
                    None => continue,
                };
                if p_buf.len() < 0xD8 { continue; }
                let c_ptr = u64::from_le_bytes([
                    p_buf[0xC8], p_buf[0xC9], p_buf[0xCA], p_buf[0xCB],
                    p_buf[0xCC], p_buf[0xCD], p_buf[0xCE], p_buf[0xCF]
                ]);
                if c_ptr <= 0x1000000 || c_ptr >= 0x7FFFFFFFFFFF { continue; }

                if let Some(c_buf) = driver.read_bytes(c_ptr, 0x20) {
                    if c_buf.len() < 0x18 { continue; }
                    let team_ptr = u64::from_le_bytes([
                        c_buf[0x10], c_buf[0x11], c_buf[0x12], c_buf[0x13],
                        c_buf[0x14], c_buf[0x15], c_buf[0x16], c_buf[0x17]
                    ]);
                    if team_ptr <= 0x1000000 || team_ptr >= 0x7FFFFFFFFFFF { continue; }

                    if let Some(t_buf) = driver.read_bytes(team_ptr, 0x38) {
                        if t_buf.len() < 0x38 { continue; }
                        let club_ptr = u64::from_le_bytes([
                            t_buf[0x30], t_buf[0x31], t_buf[0x32], t_buf[0x33],
                            t_buf[0x34], t_buf[0x35], t_buf[0x36], t_buf[0x37]
                        ]);
                        if club_ptr <= 0x1000000 || club_ptr >= 0x7FFFFFFFFFFF { continue; }

                        if let Some(cl_buf) = driver.read_bytes(club_ptr, 0xD0) {
                            if cl_buf.len() < 0xD0 { continue; }
                            let full_p = u64::from_le_bytes([
                                cl_buf[0xC0], cl_buf[0xC1], cl_buf[0xC2], cl_buf[0xC3],
                                cl_buf[0xC4], cl_buf[0xC5], cl_buf[0xC6], cl_buf[0xC7]
                            ]);
                            let short_p = u64::from_le_bytes([
                                cl_buf[0xC8], cl_buf[0xC9], cl_buf[0xCA], cl_buf[0xCB],
                                cl_buf[0xCC], cl_buf[0xCD], cl_buf[0xCE], cl_buf[0xCF]
                            ]);
                            let club_full = if full_p > 0x10000 { driver.read_fm_string(full_p) } else { String::new() };
                            let club_short = if short_p > 0x10000 { driver.read_fm_string(short_p) } else { String::new() };
                            let resolved_club = if !club_short.is_empty() { club_short } else { club_full };
                            let club_id = (club_ptr & 0xFFFFFF) as u32;

                            let f_entry = u64::from_le_bytes([
                                p_buf[0x58], p_buf[0x59], p_buf[0x5A], p_buf[0x5B],
                                p_buf[0x5C], p_buf[0x5D], p_buf[0x5E], p_buf[0x5F]
                            ]);
                            let l_entry = u64::from_le_bytes([
                                p_buf[0x60], p_buf[0x61], p_buf[0x62], p_buf[0x63],
                                p_buf[0x64], p_buf[0x65], p_buf[0x66], p_buf[0x67]
                            ]);
                            let f_ptr = if f_entry > 0x10000 { driver.read_u64(f_entry).unwrap_or(0) } else { 0 };
                            let l_ptr = if l_entry > 0x10000 { driver.read_u64(l_entry).unwrap_or(0) } else { 0 };
                            let f_name = if f_ptr > 0x10000 { driver.read_fm_string(f_ptr) } else { String::new() };
                            let l_name = if l_ptr > 0x10000 { driver.read_fm_string(l_ptr) } else { String::new() };
                            let direct_name_ptr = u64::from_le_bytes([
                                p_buf[0x48], p_buf[0x49], p_buf[0x4A], p_buf[0x4B],
                                p_buf[0x4C], p_buf[0x4D], p_buf[0x4E], p_buf[0x4F]
                            ]);
                            let direct_name = if direct_name_ptr > 0x10000 { driver.read_fm_string(direct_name_ptr) } else { String::new() };
                            let mgr_name = format!("{} {}", f_name, l_name).trim().to_string();
                            let final_mgr = if !mgr_name.is_empty() { mgr_name } else if !direct_name.is_empty() { direct_name } else { "Human Manager".to_string() };

                            if !resolved_club.is_empty() {
                                return Some((final_mgr, club_id, resolved_club));
                            }
                        }
                    }
                }
            }
        }

        current_end = start_idx;
        if count - current_end >= 50000 {
            break;
        }
    }
    None
}

pub fn get_process_status() -> ProcessStatus {
    let (pid, base) = match find_fm_process() {
        Some((p, b)) => (p, b),
        None => {
            return ProcessStatus {
                is_connected: false,
                pid: None,
                module_base: None,
                build_version: None,
                invariants_valid: false,
                active_manager_name: None,
                active_club_id: None,
                active_club_name: None,
            };
        }
    };

    let driver = match ProcessHandle::open_read(pid) {
        Some(d) => d,
        None => {
            return ProcessStatus {
                is_connected: false,
                pid: Some(pid),
                module_base: Some(base),
                build_version: None,
                invariants_valid: false,
                active_manager_name: None,
                active_club_id: None,
                active_club_name: None,
            };
        }
    };

    for build in KNOWN_BUILDS {
        let table_base = base.wrapping_add(build.global_table_rva);
        if verify_invariants(&driver, table_base) {
            let cache_lock = HUMAN_CLUB_CACHE.get_or_init(|| Mutex::new(None));
            let cached = cache_lock
                .lock()
                .ok()
                .and_then(|g| g.clone())
                .filter(|(cached_pid, _, _, _)| *cached_pid == pid);

            let (mgr, club_id, club_name) = if let Some((_, m, id, n)) = cached {
                (Some(m), Some(id), Some(n))
            } else if let Some((m, id, n)) = resolve_active_human_club(&driver, table_base) {
                if let Ok(mut guard) = cache_lock.lock() {
                    *guard = Some((pid, m.clone(), id, n.clone()));
                }
                (Some(m), Some(id), Some(n))
            } else {
                (Some("Human Manager".to_string()), None, None)
            };

            return ProcessStatus {
                is_connected: true,
                pid: Some(pid),
                module_base: Some(base),
                build_version: Some(build.version.to_string()),
                invariants_valid: true,
                active_manager_name: mgr,
                active_club_id: club_id,
                active_club_name: club_name,
            };
        }
    }

    ProcessStatus {
        is_connected: true,
        pid: Some(pid),
        module_base: Some(base),
        build_version: Some("Unknown Build".to_string()),
        invariants_valid: false,
        active_manager_name: None,
        active_club_id: None,
        active_club_name: None,
    }
}
