use rayon::prelude::*;
use std::ffi::c_void;
use std::sync::{Mutex, OnceLock};
use super::driver::ProcessHandle;
use super::types::ProcessStatus;

static HUMAN_CLUB_CACHE: OnceLock<Mutex<Option<(u32, u64, String, u32, String)>>> = OnceLock::new();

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

/// Clears any cached active human manager/club resolution.
pub fn invalidate_human_club_cache() {
    let lock = HUMAN_CLUB_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = lock.lock() {
        *guard = None;
    }
}

/// Stores a resolved active human manager/club tuple keyed by `(pid, table_base)`.
pub fn set_human_club_cache(pid: u32, table_base: u64, mgr: String, club_id: u32, club_name: String) {
    let lock = HUMAN_CLUB_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = lock.lock() {
        *guard = Some((pid, table_base, mgr, club_id, club_name));
    }
}

#[inline]
fn read_u64_le(buf: &[u8], offset: usize) -> Option<u64> {
    let slice = buf.get(offset..offset + 8)?;
    Some(u64::from_le_bytes([
        slice[0], slice[1], slice[2], slice[3], slice[4], slice[5], slice[6], slice[7],
    ]))
}

fn read_people_vector_ptrs(driver: &ProcessHandle, v_start: u64, v_end: u64, count: usize) -> Vec<(usize, u64)> {
    let bytes_to_read = (v_end.saturating_sub(v_start)) as usize;
    if bytes_to_read >= count.saturating_mul(8) {
        if let Some(raw_bytes) = driver.read_bytes(v_start, bytes_to_read) {
            return raw_bytes
                .chunks_exact(8)
                .enumerate()
                .filter_map(|(idx, c)| {
                    let ptr = u64::from_le_bytes([c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7]]);
                    if (0x1000000..=0x7FFFFFFFFFFF).contains(&ptr) {
                        Some((idx, ptr))
                    } else {
                        None
                    }
                })
                .collect();
        }
    }

    // Fallback: read entire vector in chunks across 0..count with no cutoff
    let chunk_size = 4000usize;
    let mut ptrs = Vec::with_capacity(count / 2);
    let mut start_idx = 0usize;
    while start_idx < count {
        let chunk_count = (count - start_idx).min(chunk_size);
        if let Some(buf) = driver.read_bytes(v_start + (start_idx as u64 * 8), chunk_count * 8) {
            for (local_idx, c) in buf.chunks_exact(8).enumerate() {
                let ptr = u64::from_le_bytes([c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7]]);
                if (0x1000000..=0x7FFFFFFFFFFF).contains(&ptr) {
                    ptrs.push((start_idx + local_idx, ptr));
                }
            }
        }
        start_idx += chunk_count;
    }
    ptrs
}

fn inspect_human_manager_at(driver: &ProcessHandle, idx: usize, person_ptr: u64) -> Option<(usize, String, u32, String)> {
    let vt = driver.read_u64(person_ptr)?;
    let low16 = (vt & 0xFFFF) as u16;
    if !matches!(low16, 0xA388 | 0xA368 | 0x8318 | 0xF6F8 | 0x61E8 | 0x0A88) {
        return None;
    }

    let p_buf = driver.read_bytes(person_ptr, 0x16C)?;
    let c_ptr = read_u64_le(&p_buf, 0xC8)?;
    if !(0x1000001..0x7FFFFFFFFFFF).contains(&c_ptr) {
        return None;
    }

    let c_buf = driver.read_bytes(c_ptr, 0x20)?;
    let team_ptr = read_u64_le(&c_buf, 0x10)?;
    if !(0x1000001..0x7FFFFFFFFFFF).contains(&team_ptr) {
        return None;
    }

    let t_buf = driver.read_bytes(team_ptr, 0x38)?;
    let club_ptr = read_u64_le(&t_buf, 0x30)?;
    if !(0x1000001..0x7FFFFFFFFFFF).contains(&club_ptr) {
        return None;
    }

    let cl_buf = driver.read_bytes(club_ptr, 0xD0)?;
    let full_p = read_u64_le(&cl_buf, 0xC0).unwrap_or(0);
    let short_p = read_u64_le(&cl_buf, 0xC8).unwrap_or(0);
    let club_full = if full_p > 0x10000 { driver.read_fm_string(full_p) } else { String::new() };
    let club_short = if short_p > 0x10000 { driver.read_fm_string(short_p) } else { String::new() };
    let resolved_club = if !club_short.is_empty() { club_short } else { club_full };

    if resolved_club.is_empty() || resolved_club.eq_ignore_ascii_case("Free Agent") {
        return None;
    }

    let club_id = (club_ptr & 0xFFFFFF) as u32;
    let f_entry = read_u64_le(&p_buf, 0x58).unwrap_or(0);
    let l_entry = read_u64_le(&p_buf, 0x60).unwrap_or(0);
    let f_ptr = if f_entry > 0x10000 { driver.read_u64(f_entry).unwrap_or(0) } else { 0 };
    let l_ptr = if l_entry > 0x10000 { driver.read_u64(l_entry).unwrap_or(0) } else { 0 };
    let f_name = if f_ptr > 0x10000 { driver.read_fm_string(f_ptr) } else { String::new() };
    let l_name = if l_ptr > 0x10000 { driver.read_fm_string(l_ptr) } else { String::new() };
    let direct_name_ptr = read_u64_le(&p_buf, 0x48).unwrap_or(0);
    let direct_name = if direct_name_ptr > 0x10000 { driver.read_fm_string(direct_name_ptr) } else { String::new() };

    let mgr_name = format!("{} {}", f_name, l_name).trim().to_string();
    let final_mgr = if !mgr_name.is_empty() {
        mgr_name
    } else if !direct_name.is_empty() {
        direct_name
    } else {
        "Human Manager".to_string()
    };

    Some((idx, final_mgr, club_id, resolved_club))
}

/// Validates build invariants first and resolves the active human manager & club across `KNOWN_BUILDS`.
pub fn resolve_verified_active_human_club(driver: &ProcessHandle, base: u64) -> Option<(u64, String, u32, String)> {
    for build in KNOWN_BUILDS {
        let table_base = base.wrapping_add(build.global_table_rva);
        if verify_invariants(driver, table_base) {
            return resolve_active_human_club(driver, table_base)
                .map(|(m, cid, cname)| (table_base, m, cid, cname));
        }
    }
    None
}

pub fn resolve_active_human_club(driver: &ProcessHandle, table_base: u64) -> Option<(String, u32, String)> {
    if !verify_invariants(driver, table_base) {
        return None;
    }

    let cache_lock = HUMAN_CLUB_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache_lock.lock() {
        if let Some((cached_pid, cached_base, ref mgr, cid, ref cname)) = *guard {
            if cached_pid == driver.pid && cached_base == table_base {
                return Some((mgr.clone(), cid, cname.clone()));
            }
        }
    }

    let (v_start, v_end, count) = resolve_global_vector(driver, table_base, 0xB8)?;
    if count == 0 || count > 2_000_000 {
        return None;
    }

    let person_ptrs = read_people_vector_ptrs(driver, v_start, v_end, count);
    let resolved = person_ptrs
        .par_iter()
        .filter_map(|&(idx, person_ptr)| inspect_human_manager_at(driver, idx, person_ptr))
        .max_by_key(|(idx, _, _, _)| *idx);

    if let Some((_, final_mgr, club_id, resolved_club)) = resolved {
        set_human_club_cache(
            driver.pid,
            table_base,
            final_mgr.clone(),
            club_id,
            resolved_club.clone(),
        );
        Some((final_mgr, club_id, resolved_club))
    } else {
        None
    }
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
            let (mgr, club_id, club_name) = match resolve_active_human_club(&driver, table_base) {
                Some((m, id, n)) => (Some(m), Some(id), Some(n)),
                None => (Some("Human Manager".to_string()), None, None),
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
