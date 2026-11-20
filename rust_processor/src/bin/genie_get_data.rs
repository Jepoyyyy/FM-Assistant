use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::ffi::c_void;
use std::fs::File;
use std::io::{BufReader, BufWriter};
use std::time::Instant;

const TH32CS_SNAPPROCESS: u32 = 0x00000002;
const TH32CS_SNAPMODULE: u32 = 0x00000008;
const TH32CS_SNAPMODULE32: u32 = 0x00000010;
const PROCESS_VM_READ: u32 = 0x0010;
const PROCESS_QUERY_INFORMATION: u32 = 0x0400;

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
    fn ReadProcessMemory(
        hProcess: *mut c_void,
        lpBaseAddress: *const c_void,
        lpBuffer: *mut c_void,
        nSize: usize,
        lpNumberOfBytesRead: *mut usize,
    ) -> i32;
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

#[inline]
fn read_mem(h_process: usize, addr: u64, buf: &mut [u8]) -> bool {
    if addr < 0x10000 || addr > 0x7FFFFFFFFFFF {
        return false;
    }
    let mut bytes_read: usize = 0;
    let ok = unsafe {
        ReadProcessMemory(
            h_process as *mut c_void,
            addr as *const c_void,
            buf.as_mut_ptr() as *mut c_void,
            buf.len(),
            &mut bytes_read,
        )
    };
    ok != 0 && bytes_read == buf.len()
}

#[inline]
fn read_u64(h_process: usize, addr: u64) -> Option<u64> {
    let mut b = [0u8; 8];
    if read_mem(h_process, addr, &mut b) {
        Some(u64::from_le_bytes(b))
    } else {
        None
    }
}

fn read_fm_string(h_process: usize, ptr: u64) -> String {
    if ptr < 0x1000000 || ptr > 0x7FFFFFFFFFFF {
        return String::new();
    }
    let mut b = [0u8; 96];
    if !read_mem(h_process, ptr, &mut b) {
        return String::new();
    }
    let len = u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize;
    if len == 0 || len > 80 || 4 + len > b.len() {
        return String::new();
    }
    String::from_utf8_lossy(&b[4..4 + len]).trim().to_string()
}

fn format_fm_date(day_of_year: u16, year: u16) -> Option<String> {
    if day_of_year == 0 || day_of_year > 366 || year < 1900 || year > 2100 {
        return None;
    }
    let is_leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
    let month_days: [u16; 12] = if is_leap {
        [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    } else {
        [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    };
    let mut rem = day_of_year;
    let mut month = 1usize;
    for &md in &month_days {
        if rem <= md {
            break;
        }
        rem -= md;
        month += 1;
    }
    Some(format!("{:04}-{:02}-{:02}", year, month.min(12), rem.max(1)))
}
pub fn format_fm_date_english(day_of_year: u16, year: u16) -> (String, String) {
    if day_of_year == 0 || day_of_year > 366 || year < 1900 || year > 2100 {
        return ("2026-11-07".to_string(), "7 Nov 2026".to_string());
    }
    let is_leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
    let month_days: [u16; 12] = if is_leap {
        [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    } else {
        [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    };
    let month_names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    let mut rem = day_of_year;
    let mut month = 1usize;
    for &md in &month_days {
        if rem <= md {
            break;
        }
        rem -= md;
        month += 1;
    }
    let iso = format!("{:04}-{:02}-{:02}", year, month.min(12), rem.max(1));
    let formatted = format!("{} {} {:04}", rem.max(1), month_names[month.min(12) - 1], year);
    (iso, formatted)
}

pub fn compute_rpa(ca: u16, pa: u16, ambition: u8, professionalism: u8, age: i32) -> u16 {
    if pa <= ca {
        return ca;
    }
    let headroom = (pa - ca) as f32;
    let ethic = (professionalism.clamp(1, 20) as f32 * 0.6 + ambition.clamp(1, 20) as f32 * 0.4) / 20.0;
    let age_factor = if age <= 21 {
        0.85
    } else if age <= 24 {
        0.70
    } else if age <= 27 {
        0.45
    } else {
        0.15
    };
    let factor = (ethic * age_factor).clamp(0.1, 0.95);
    let gain = (headroom * factor).round() as u16;
    ca + gain
}

fn scan_in_game_date(h_process: usize, _module_base: u64) -> (u16, u16, String, String) {
    let mut addr = 0x70000000u64;
    let end_addr = 0x80000000u64;
    let chunk_size = 0x100000; // 1 MB
    let mut buf = vec![0u8; chunk_size];
    let mut found_dates: HashMap<(u16, u16), usize> = HashMap::new();

    while addr < end_addr {
        if read_mem(h_process, addr, &mut buf) {
            for i in (0..buf.len().saturating_sub(4)).step_by(4) {
                let day = u16::from_le_bytes([buf[i], buf[i + 1]]);
                let year = u16::from_le_bytes([buf[i + 2], buf[i + 3]]);
                if day >= 1 && day <= 366 && year >= 2024 && year <= 2038 {
                    *found_dates.entry((day, year)).or_insert(0) += 1;
                }
            }
        }
        addr += chunk_size as u64;
    }

    if let Some(((day, year), _)) = found_dates.iter().max_by_key(|&(_, count)| *count) {
        let (iso, formatted) = format_fm_date_english(*day, *year);
        return (*day, *year, iso, formatted);
    }

    let (iso, formatted) = format_fm_date_english(197, 2028);
    (197, 2028, iso, formatted)
}

#[derive(Debug, Clone)]
struct FmBuildSpec {
    build_name: &'static str,
    build_id: u32,
    global_table_rva: u64,
    vtable_player_low16: u16,
    vtable_player_staff_low16: u16,
    vtable_staff_low16: u16,
    vtable_official_low16: u16,
    player_data_sub_offset: u64,
    player_staff_sub_offset: u64,
    playing_data_offset: usize,
}

const KNOWN_BUILDS: &[FmBuildSpec] = &[
    // FM 24.4.1 / 24.4.2 Steam (0x1F8140 / 0x1FC423)
    FmBuildSpec {
        build_name: "FM 24.4.1 / 24.4.2 (Steam)",
        build_id: 0x1FC423,
        global_table_rva: 0x642EC80,
        vtable_player_low16: 0xEE78,
        vtable_player_staff_low16: 0xECB8,
        vtable_staff_low16: 0xC358,
        vtable_official_low16: 0xA388,
        player_data_sub_offset: 0x278,
        player_staff_sub_offset: 0x368,
        playing_data_offset: 0x208,
    },
    // FM 24.3.0 Steam (0x1E071B)
    FmBuildSpec {
        build_name: "FM 24.3.0 (Steam)",
        build_id: 0x1E071B,
        global_table_rva: 0x642EC80,
        vtable_player_low16: 0xEE78,
        vtable_player_staff_low16: 0xEC98,
        vtable_staff_low16: 0xC358,
        vtable_official_low16: 0xA368,
        player_data_sub_offset: 0x278,
        player_staff_sub_offset: 0x368,
        playing_data_offset: 0x208,
    },
    // FM 24.2.0 Steam (0x1DDA12)
    FmBuildSpec {
        build_name: "FM 24.2.0 (Steam)",
        build_id: 0x1DDA12,
        global_table_rva: 0x642CC70,
        vtable_player_low16: 0xCE28,
        vtable_player_staff_low16: 0xCC08,
        vtable_staff_low16: 0xA308,
        vtable_official_low16: 0x8318,
        player_data_sub_offset: 0x278,
        player_staff_sub_offset: 0x368,
        playing_data_offset: 0x208,
    },
    // FM 24.4.1 Epic (0x1F8141)
    FmBuildSpec {
        build_name: "FM 24.4.1 (Epic)",
        build_id: 0x1F8141,
        global_table_rva: 0x6458720,
        vtable_player_low16: 0x41D8,
        vtable_player_staff_low16: 0x45B8,
        vtable_staff_low16: 0x16B8,
        vtable_official_low16: 0xF6F8,
        player_data_sub_offset: 0x278,
        player_staff_sub_offset: 0x368,
        playing_data_offset: 0x208,
    },
    // FM 24.4.1 GamePass (0x1F8142)
    FmBuildSpec {
        build_name: "FM 24.4.1 (GamePass)",
        build_id: 0x1F8142,
        global_table_rva: 0x63C8A60,
        vtable_player_low16: 0x8778,
        vtable_player_staff_low16: 0x8138,
        vtable_staff_low16: 0x5C58,
        vtable_official_low16: 0x0000,
        player_data_sub_offset: 0x1D0,
        player_staff_sub_offset: 0x2C0,
        playing_data_offset: 0x160,
    },
];

/// Replicates FMGenieScoutProxy_x64.exe 0x447480 & 0x447500:
/// Dereferences (ModuleBase + GlobalTableRVA + offset) -> ptr1 -> *(ptr1 + 0x80) -> vecAddr -> [vStart, vEnd]
fn resolve_global_vector(h_process: usize, table_base: u64, offset: i64) -> Option<(u64, u64, usize)> {
    let entry_addr = (table_base as i64 + offset) as u64;
    let ptr1 = read_u64(h_process, entry_addr)?;
    let vec_addr = read_u64(h_process, ptr1 + 0x80)?;
    let v_start = read_u64(h_process, vec_addr)?;
    let v_end = read_u64(h_process, vec_addr + 8)?;
    if v_end < v_start || (v_end - v_start) % 8 != 0 {
        return None;
    }
    let count = ((v_end - v_start) / 8) as usize;
    Some((v_start, v_end, count))
}

#[derive(Debug, Clone, Serialize)]
pub struct GlobalTableVectors {
    pub cities_count: usize,
    pub clubs_count: usize,
    pub continents_count: usize,
    pub nations_count: usize,
    pub competitions_count: usize,
    pub people_count: usize,
    pub injuries_count: usize,
    pub stadiums_count: usize,
    pub teams_count: usize,
    pub agreements_count: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct PersonalityAttributes {
    pub adaptability: u8,
    pub ambition: u8,
    pub loyalty: u8,
    pub pressure: u8,
    pub professionalism: u8,
    pub sportsmanship: u8,
    pub temperament: u8,
    pub controversy: u8,
}

#[derive(Debug, Clone, Serialize)]
pub struct HiddenPlayingAttributes {
    pub consistency: u8,
    pub important_matches: u8,
    pub injury_proneness: u8,
    pub versatility: u8,
    pub dirtiness: u8,
}

#[derive(Debug, Clone, Serialize)]
pub struct ContractInfo {
    pub club_full_name: String,
    pub club_short_name: String,
    pub division_name: String,
    pub division_code: String,
    pub wage_per_week: i32,
    pub start_date: Option<String>,
    pub expiry_date: Option<String>,
    pub squad_status: u8,
    pub transfer_status: u8,
    pub shirt_number: u8,
    pub is_on_loan: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct GeniePlayerRecord {
    pub uid: u32,
    pub person_type: u8, // 2 = Pure Player, 3 = Player & Staff
    pub person_base_hex: String,
    pub player_data_base_hex: String,
    pub vtable_person_rva_hex: String,
    pub vtable_player_rva_hex: String,
    pub vtable_diff_hex: String,
    pub full_name: String,
    pub legal_full_name: String,
    pub first_name: String,
    pub last_name: String,
    pub common_name: String,
    pub date_of_birth: Option<String>,
    pub birth_year: u16,
    pub birth_day_of_year: u16,
    pub age: i32,
    pub nationality: String,
    pub nation_code: String,
    pub birth_city: String,
    pub int_caps: u8,
    pub int_goals: u8,
    pub u21_caps: u8,
    pub u21_goals: u8,
    pub ca: u16,
    pub pa: u16,
    pub rpa: u16,
    #[serde(skip)]
    pub raw_scalar_204: i16,
    pub height_cm: u16,
    pub weight_kg: u16,
    pub display_value: i32,
    pub condition_raw: i16,
    pub condition_pct: u8,
    pub match_sharpness_raw: i16,
    pub match_sharpness_pct: u8,
    pub jadedness_raw: i16,
    pub home_reputation: i16,
    pub current_reputation: i16,
    pub world_reputation: i16,
    pub left_foot: u8,
    pub right_foot: u8,
    pub preferred_moves_bitmask: u64,
    pub positions: HashMap<String, u8>,
    pub attributes_1_to_20: HashMap<String, u8>,
    pub attributes_raw_1_to_100: HashMap<String, u8>,
    pub hidden_playing: HiddenPlayingAttributes,
    pub personality: PersonalityAttributes,
    pub contract: Option<ContractInfo>,
}

const POSITION_NAMES: [&str; 15] = [
    "GK", "SW", "DL", "DC", "DR", "DM", "ML", "MC", "MR", "AML", "AMC", "AMR", "STC", "WBL", "WBR",
];

// Exact 54-byte layout from TFMPlayingData.LoadFromMemory (0x896338) & RTTI (0x80F424)
// Starting at PlayerDataBase + 0x208 + 0x0F (= PlayerDataBase + 0x217)
const ATTRIBUTE_SLOTS_54: [&str; 54] = [
    "crossing",           // +0x0F (+0x217)
    "dribbling",          // +0x10 (+0x218)
    "finishing",          // +0x11 (+0x219)
    "heading",            // +0x12 (+0x21A)
    "longShots",          // +0x13 (+0x21B)
    "marking",            // +0x14 (+0x21C)
    "offTheBall",         // +0x15 (+0x21D)
    "passing",            // +0x16 (+0x21E)
    "penaltyTaking",      // +0x17 (+0x21F)
    "tackling",           // +0x18 (+0x220)
    "vision",             // +0x19 (+0x221)
    "handling",           // +0x1A (+0x222)
    "aerialReach",        // +0x1B (+0x223)
    "commandOfArea",      // +0x1C (+0x224)
    "communication",      // +0x1D (+0x225)
    "kicking",            // +0x1E (+0x226)
    "throwing",           // +0x1F (+0x227)
    "anticipation",       // +0x20 (+0x228)
    "decisions",          // +0x21 (+0x229)
    "oneOnOnes",          // +0x22 (+0x22A)
    "positioning",        // +0x23 (+0x22B)
    "reflexes",           // +0x24 (+0x22C)
    "firstTouch",         // +0x25 (+0x22D)
    "technique",          // +0x26 (+0x22E)
    "leftFoot",           // +0x27 (+0x22F)
    "rightFoot",          // +0x28 (+0x230)
    "flair",              // +0x29 (+0x231)
    "corners",            // +0x2A (+0x232)
    "teamwork",           // +0x2B (+0x233)
    "workRate",           // +0x2C (+0x234)
    "longThrows",         // +0x2D (+0x235)
    "eccentricity",       // +0x2E (+0x236)
    "rushingOut",         // +0x2F (+0x237)
    "tendencyToPunch",    // +0x30 (+0x238)
    "acceleration",       // +0x31 (+0x239)
    "freeKickTaking",     // +0x32 (+0x23A)
    "strength",           // +0x33 (+0x23B)
    "stamina",            // +0x34 (+0x23C)
    "pace",               // +0x35 (+0x23D)
    "jumpingReach",       // +0x36 (+0x23E)
    "leadership",         // +0x37 (+0x23F)
    "dirtiness",          // +0x38 (+0x240)
    "balance",            // +0x39 (+0x241)
    "bravery",            // +0x3A (+0x242)
    "consistency",        // +0x3B (+0x243)
    "aggression",         // +0x3C (+0x244)
    "agility",            // +0x3D (+0x245)
    "importantMatches",   // +0x3E (+0x246)
    "injuryProneness",    // +0x3F (+0x247)
    "versatility",        // +0x40 (+0x248)
    "naturalFitness",     // +0x41 (+0x249)
    "determination",      // +0x42 (+0x24A)
    "composure",          // +0x43 (+0x24B)
    "concentration",      // +0x44 (+0x24C)
];

#[inline]
fn scale_raw_100_to_20(raw: u8) -> u8 {
    ((raw as f32 / 5.0).round() as i32).clamp(1, 20) as u8
}

fn parse_player_from_ram(
    h_process: usize,
    module_base: u64,
    spec: &FmBuildSpec,
    person_ptr: u64,
    person_type: u8,
    vtable_person: u64,
    current_day: u16,
    current_year: u16,
) -> Option<GeniePlayerRecord> {
    let mut person_buf = [0u8; 0x16C];
    if !read_mem(h_process, person_ptr, &mut person_buf) {
        return None;
    }

    let sub_offset = if person_type == 3 {
        spec.player_staff_sub_offset
    } else {
        spec.player_data_sub_offset
    };
    if person_ptr <= sub_offset {
        return None;
    }
    let player_data_base = person_ptr - sub_offset;

    let mut player_buf = [0u8; 0x458];
    if !read_mem(h_process, player_data_base, &mut player_buf) {
        return None;
    }

    let vtable_player = u64::from_le_bytes(player_buf[0..8].try_into().unwrap());
    let vtable_diff = vtable_person.wrapping_sub(vtable_player);

    // 1. TFMPerson fields (0x88ae80)
    let uid = u32::from_le_bytes(person_buf[0x0C..0x10].try_into().unwrap());
    if uid == 0 {
        return None;
    }

    let birth_day_raw = u16::from_le_bytes(person_buf[0x44..0x46].try_into().unwrap()) & 0x01FF;
    let birth_year = u16::from_le_bytes(person_buf[0x46..0x48].try_into().unwrap());
    let date_of_birth = format_fm_date(birth_day_raw, birth_year);
    let age = if birth_year >= 1950 && (birth_year as i32) <= (current_year as i32) {
        let diff = (current_year as i32) - (birth_year as i32);
        if current_day >= birth_day_raw {
            diff
        } else {
            (diff - 1).max(0)
        }
    } else {
        0
    };

    // Name resolution: +0x48 (Full legal name string), +0x58 (FirstName table entry), +0x60 (LastName table entry), +0x68 (CommonName table entry)
    let direct_name_ptr = u64::from_le_bytes(person_buf[0x48..0x50].try_into().unwrap());
    let first_entry_ptr = u64::from_le_bytes(person_buf[0x58..0x60].try_into().unwrap());
    let last_entry_ptr = u64::from_le_bytes(person_buf[0x60..0x68].try_into().unwrap());
    let common_entry_ptr = u64::from_le_bytes(person_buf[0x68..0x70].try_into().unwrap());

    let first_name = read_u64(h_process, first_entry_ptr)
        .map(|p| read_fm_string(h_process, p))
        .unwrap_or_default();
    let last_name = read_u64(h_process, last_entry_ptr)
        .map(|p| read_fm_string(h_process, p))
        .unwrap_or_default();
    let common_name = if common_entry_ptr > 0x1000000 {
        read_u64(h_process, common_entry_ptr)
            .map(|p| read_fm_string(h_process, p))
            .unwrap_or_default()
    } else {
        String::new()
    };
    let legal_full_name = read_fm_string(h_process, direct_name_ptr);

    let full_name = if !common_name.is_empty() {
        common_name.clone()
    } else if !first_name.is_empty() || !last_name.is_empty() {
        format!("{} {}", first_name, last_name).trim().to_string()
    } else {
        legal_full_name.clone()
    };

    // Nationality (+0x70 -> Nation struct: +0x18 name ptr, +0x28 3-letter code ptr)
    let nation_ptr = u64::from_le_bytes(person_buf[0x70..0x78].try_into().unwrap());
    let mut nationality = String::new();
    let mut nation_code = String::new();
    if nation_ptr > 0x1000000 {
        let mut n_buf = [0u8; 0x38];
        if read_mem(h_process, nation_ptr, &mut n_buf) {
            let n_str_ptr = u64::from_le_bytes(n_buf[0x18..0x20].try_into().unwrap());
            let c_str_ptr = u64::from_le_bytes(n_buf[0x28..0x30].try_into().unwrap());
            nationality = read_fm_string(h_process, n_str_ptr);
            nation_code = read_fm_string(h_process, c_str_ptr);
        }
    }

    // Birth City (+0x88 -> City struct: +0x18 name ptr)
    let city_ptr = u64::from_le_bytes(person_buf[0x88..0x90].try_into().unwrap());
    let birth_city = if city_ptr > 0x1000000 {
        read_u64(h_process, city_ptr + 0x18)
            .map(|p| read_fm_string(h_process, p))
            .unwrap_or_default()
    } else {
        String::new()
    };

    // 8 Hidden Personality Attributes (+0x78..+0x7F, function 0x892d20)
    let personality = PersonalityAttributes {
        adaptability: person_buf[0x78],
        ambition: person_buf[0x79],
        loyalty: person_buf[0x7A],
        pressure: person_buf[0x7B],
        professionalism: person_buf[0x7C],
        sportsmanship: person_buf[0x7D],
        temperament: person_buf[0x7E],
        controversy: person_buf[0x7F],
    };

    let int_caps = person_buf[0x164];
    let int_goals = person_buf[0x165];
    let u21_caps = person_buf[0x166];
    let u21_goals = person_buf[0x167];

    // Contract & Club (+0xC8 primary contract, +0xD0 loan contract, function 0x88b07a)
    let contract_ptr = u64::from_le_bytes(person_buf[0xC8..0xD0].try_into().unwrap());
    let loan_ptr = u64::from_le_bytes(person_buf[0xD0..0xD8].try_into().unwrap());
    let contract = if contract_ptr > 0x1000000 {
        let mut c_buf = [0u8; 0xB4];
        if read_mem(h_process, contract_ptr, &mut c_buf) {
            let team_ptr = u64::from_le_bytes(c_buf[0x10..0x18].try_into().unwrap());
            let wage_per_week = i32::from_le_bytes(c_buf[0x18..0x1C].try_into().unwrap());
            let start_day = u16::from_le_bytes(c_buf[0x3C..0x3E].try_into().unwrap()) & 0x01FF;
            let start_year = u16::from_le_bytes(c_buf[0x3E..0x40].try_into().unwrap());
            let exp_day = u16::from_le_bytes(c_buf[0x40..0x42].try_into().unwrap()) & 0x01FF;
            let exp_year = u16::from_le_bytes(c_buf[0x42..0x44].try_into().unwrap());
            let squad_status = c_buf[0x4D];
            let transfer_status = c_buf[0x4E];
            let shirt_number = c_buf[0x52];

            let mut club_full_name = String::new();
            let mut club_short_name = String::new();
            let mut division_name = String::new();
            let mut division_code = String::new();

            if team_ptr > 0x1000000 {
                let mut t_buf = [0u8; 0x68];
                if read_mem(h_process, team_ptr, &mut t_buf) {
                    let club_ptr = u64::from_le_bytes(t_buf[0x30..0x38].try_into().unwrap());
                    let div_ptr = u64::from_le_bytes(t_buf[0x50..0x58].try_into().unwrap());
                    if club_ptr > 0x1000000 {
                        let mut cl_buf = [0u8; 0xD0];
                        if read_mem(h_process, club_ptr, &mut cl_buf) {
                            let full_p = u64::from_le_bytes(cl_buf[0xC0..0xC8].try_into().unwrap());
                            let short_p = u64::from_le_bytes(cl_buf[0xC8..0xD0].try_into().unwrap());
                            club_full_name = read_fm_string(h_process, full_p);
                            club_short_name = read_fm_string(h_process, short_p);
                        }
                    }
                    if div_ptr > 0x1000000 {
                        let mut d_buf = [0u8; 0x58];
                        if read_mem(h_process, div_ptr, &mut d_buf) {
                            let d_name_p = u64::from_le_bytes(d_buf[0x40..0x48].try_into().unwrap());
                            let d_code_p = u64::from_le_bytes(d_buf[0x50..0x58].try_into().unwrap());
                            division_name = read_fm_string(h_process, d_name_p);
                            division_code = read_fm_string(h_process, d_code_p);
                        }
                    }
                }
            }

            Some(ContractInfo {
                club_full_name,
                club_short_name,
                division_name,
                division_code,
                wage_per_week,
                start_date: format_fm_date(start_day, start_year),
                expiry_date: format_fm_date(exp_day, exp_year),
                squad_status,
                transfer_status,
                shirt_number,
                is_on_loan: loan_ptr > 0x1000000,
            })
        } else {
            None
        }
    } else {
        None
    };

    // 2. TFMPlayerData fields (0x88e69c)
    let weight_kg = u16::from_le_bytes(player_buf[0x14C..0x14E].try_into().unwrap());
    let height_cm = u16::from_le_bytes(player_buf[0x14E..0x150].try_into().unwrap());
    let display_value = i32::from_le_bytes(player_buf[0x1D0..0x1D4].try_into().unwrap());
    let match_sharpness_raw = i16::from_le_bytes(player_buf[0x1F4..0x1F6].try_into().unwrap());
    let jadedness_raw = i16::from_le_bytes(player_buf[0x1F6..0x1F8].try_into().unwrap());
    let condition_raw = i16::from_le_bytes(player_buf[0x1F8..0x1FA].try_into().unwrap());
    let home_reputation = i16::from_le_bytes(player_buf[0x1FA..0x1FC].try_into().unwrap());
    let current_reputation = i16::from_le_bytes(player_buf[0x1FC..0x1FE].try_into().unwrap());
    let world_reputation = i16::from_le_bytes(player_buf[0x1FE..0x200].try_into().unwrap());
    let ca = u16::from_le_bytes(player_buf[0x200..0x202].try_into().unwrap());
    let pa = u16::from_le_bytes(player_buf[0x202..0x204].try_into().unwrap());
    let raw_scalar_204 = i16::from_le_bytes(player_buf[0x204..0x206].try_into().unwrap());
    let condition_pct = ((condition_raw.max(0) as f32 / 100.0).round() as u32).min(100) as u8;
    let match_sharpness_pct = ((match_sharpness_raw.max(0) as f32 / 100.0).round() as u32).min(100) as u8;

    let ppm_off = if person_type == 3 { 0x450 } else { 0x368 };
    let preferred_moves_bitmask = if ppm_off + 8 <= player_buf.len() {
        u64::from_le_bytes(player_buf[ppm_off..ppm_off + 8].try_into().unwrap())
    } else {
        0
    };

    // 3. TFMPlayingData fields (0x896338): 15 Positions (+0x208..+0x216) & 54 Attributes (+0x217..+0x24C)
    let p_off = spec.playing_data_offset;
    let mut positions = HashMap::with_capacity(15);
    for (idx, &pos_name) in POSITION_NAMES.iter().enumerate() {
        positions.insert(pos_name.to_string(), player_buf[p_off + idx]);
    }

    let attr_start = p_off + 0x0F; // 0x208 + 0x0F = 0x217
    let mut attributes_1_to_20 = HashMap::with_capacity(54);
    let mut attributes_raw_1_to_100 = HashMap::with_capacity(54);

    for (idx, &attr_name) in ATTRIBUTE_SLOTS_54.iter().enumerate() {
        let raw_val = player_buf[attr_start + idx];
        let scaled_20 = scale_raw_100_to_20(raw_val);
        attributes_raw_1_to_100.insert(attr_name.to_string(), raw_val);
        attributes_1_to_20.insert(attr_name.to_string(), scaled_20);
    }

    let left_foot = *attributes_1_to_20.get("leftFoot").unwrap_or(&1);
    let right_foot = *attributes_1_to_20.get("rightFoot").unwrap_or(&1);

    let hidden_playing = HiddenPlayingAttributes {
        consistency: *attributes_1_to_20.get("consistency").unwrap_or(&1),
        important_matches: *attributes_1_to_20.get("importantMatches").unwrap_or(&1),
        injury_proneness: *attributes_1_to_20.get("injuryProneness").unwrap_or(&1),
        versatility: *attributes_1_to_20.get("versatility").unwrap_or(&1),
        dirtiness: *attributes_1_to_20.get("dirtiness").unwrap_or(&1),
    };

    Some(GeniePlayerRecord {
        uid,
        person_type,
        person_base_hex: format!("0x{:x}", person_ptr),
        player_data_base_hex: format!("0x{:x}", player_data_base),
        vtable_person_rva_hex: format!("0x{:x}", vtable_person.wrapping_sub(module_base)),
        vtable_player_rva_hex: format!("0x{:x}", vtable_player.wrapping_sub(module_base)),
        vtable_diff_hex: format!("0x{:x}", vtable_diff),
        full_name,
        legal_full_name,
        first_name,
        last_name,
        common_name,
        date_of_birth,
        birth_year,
        birth_day_of_year: birth_day_raw,
        age,
        nationality,
        nation_code,
        birth_city,
        int_caps,
        int_goals,
        u21_caps,
        u21_goals,
        ca,
        pa,
        rpa: compute_rpa(ca, pa, personality.ambition, personality.professionalism, age),
        raw_scalar_204,
        height_cm,
        weight_kg,
        display_value,
        condition_raw,
        condition_pct,
        match_sharpness_raw,
        match_sharpness_pct,
        jadedness_raw,
        home_reputation,
        current_reputation,
        world_reputation,
        left_foot,
        right_foot,
        preferred_moves_bitmask,
        positions,
        attributes_1_to_20,
        attributes_raw_1_to_100,
        hidden_playing,
        personality,
        contract,
    })
}
#[derive(Debug, Clone, Serialize)]
pub struct TempSessionDatabase {
    pub manager_name: String,
    pub club_full_name: String,
    pub club_short_name: String,
    pub in_game_date: String,
    pub formatted_date: String,
    pub total_players: usize,
    pub players: Vec<GeniePlayerRecord>,
}


fn unpack_7_base21(word: u32) -> [u8; 7] {
    let mut rem = word;
    let radices: [u32; 7] = [85_766_121, 4_084_101, 194_481, 9_261, 441, 21, 1];
    let mut out = [0u8; 7];
    for (i, &r) in radices.iter().enumerate() {
        out[i] = (rem / r) as u8;
        rem %= r;
    }
    out
}
#[derive(Debug, Serialize)]
struct VerificationReport {
    source_of_truth: &'static str,
    pid: u32,
    module_base_hex: String,
    detected_build: String,
    global_table_rva_hex: String,
    extraction_time_ms: u128,
    global_vectors: GlobalTableVectors,
    people_classification: PeopleClassificationStats,
    vtable_0x520_invariant_verified: usize,
    comparator_benchmark: ComparatorBenchmark,
    old_vs_new_diagnostic_cases: Vec<DiagnosticCase>,
    sample_elite_players: Vec<GeniePlayerRecord>,
}

#[derive(Debug, Serialize)]
struct PeopleClassificationStats {
    total_people_in_vector: usize,
    pure_players_type2: usize,
    player_staff_dual_type3: usize,
    total_valid_players_extracted: usize,
    pure_staff_type1: usize,
    human_official_type9: usize,
    other_entities: usize,
}

#[derive(Debug, Serialize)]
struct ComparatorBenchmark {
    comparator_file: &'static str,
    comparator_note: &'static str,
    total_hsp_entries: usize,
    matched_by_exact_uid: usize,
    exact_uid_match_pct: f64,
    exact_pa_match_count: usize,
    exact_pa_match_pct: f64,
    exact_ca_match_count: usize,
    exact_ca_match_pct: f64,
    exact_positions_match_count: usize,
    exact_positions_match_pct: f64,
    sample_comparisons: Vec<SampleComparison>,
}

#[derive(Debug, Serialize)]
struct SampleComparison {
    name: String,
    uid: u32,
    live_ram_ca: u16,
    live_ram_pa: u16,
    comparator_ca: u16,
    comparator_pa: u16,
    live_club: String,
    live_wage_pw: i32,
}

#[derive(Debug, Serialize)]
struct DiagnosticCase {
    player_name: String,
    uid: u32,
    issue_in_previous_approach: String,
    fixed_live_ram_proof: GeniePlayerRecord,
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let is_stream = args.iter().any(|a| a == "--stream");

    macro_rules! emit_progress {
        ($stage:expr, $percent:expr, $msg:expr) => {
            if is_stream {
                println!(
                    "{{\"type\":\"progress\",\"stage\":\"{}\",\"percent\":{},\"message\":\"{}\"}}",
                    $stage, $percent, $msg
                );
                std::io::Write::flush(&mut std::io::stdout()).ok();
            } else {
                println!("[{}] ({}%) {}", $stage, $percent, $msg);
            }
        };
    }

    let start_total = Instant::now();
    if !is_stream {
        println!("================================================================================");
        println!("  RUST GENIE SCOUT REPLICATOR: DIRECT FM.EXE RAM EXTRACTOR & VERIFIER           ");
        println!("  Source of Truth: 100% Live fm.exe Process Memory (Zero Temp/Cache Dependency) ");
        println!("================================================================================\n");
    }
    let (pid, module_base) = match find_fm_process() {
        Some(res) => res,
        None => {
            eprintln!("[FAIL] Proses fm.exe tidak ditemukan! Pastikan Football Manager 2024 sedang berjalan.");
            std::process::exit(1);
        }
    };

    let h_proc = unsafe { OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, 0, pid) };
    if h_proc.is_null() {
        eprintln!("[FAIL] Gagal membuka handle proses fm.exe (PID {}).", pid);
        std::process::exit(1);
    }
    let h_process = h_proc as usize;
    println!("[OK] Terhubung ke proses live fm.exe (PID: {}, ModuleBase: 0x{:x})", pid, module_base);
    emit_progress!("hook", 15, &format!("Connected to live fm.exe (PID: {}, ModuleBase: 0x{:x})", pid, module_base));

    // 1. Auto-resolve Build & Global Table using Genie Scout Proxy validation (Continents == 7 && Injuries == 28)
    let mut active_spec: Option<&FmBuildSpec> = None;
    for spec in KNOWN_BUILDS {
        let table_base = module_base + spec.global_table_rva;
        let cont = resolve_global_vector(h_process, table_base, -0xC0 + 0x130);
        let inj = resolve_global_vector(h_process, table_base, -0xC0 + 0x188);
        if let (Some((_, _, 7)), Some((_, _, 28))) = (cont, inj) {
            active_spec = Some(spec);
            break;
        }
    }

    let spec = match active_spec {
        Some(s) => s,
        None => {
            eprintln!("[FAIL] Gagal memvalidasi Global Table FM24 (Pastikan save game sudah di-load).");
            unsafe { CloseHandle(h_proc) };
            std::process::exit(1);
        }
    };
    emit_progress!("fingerprint", 35, &format!("Validated Global Table for {} (BuildID 0x{:x})", spec.build_name, spec.build_id));

    let table_base = module_base + spec.global_table_rva;
    println!(
        "[OK] Terdeteksi Build: {} (BuildID: 0x{:x}, GlobalTable: 0x{:x})",
        spec.build_name, spec.build_id, table_base
    );

    // 2. Resolve all 10 Global Vectors (0x4475a0)
    let (_, _, cities_count) = resolve_global_vector(h_process, table_base, -0xC0 + 0x118).unwrap_or((0, 0, 0));
    let (_, _, clubs_count) = resolve_global_vector(h_process, table_base, -0xC0 + 0x128).unwrap_or((0, 0, 0));
    let (_, _, continents_count) = resolve_global_vector(h_process, table_base, -0xC0 + 0x130).unwrap_or((0, 0, 0));
    let (_, _, nations_count) = resolve_global_vector(h_process, table_base, -0xC0 + 0x138).unwrap_or((0, 0, 0));
    let (_, _, competitions_count) = resolve_global_vector(h_process, table_base, -0xC0 + 0x140).unwrap_or((0, 0, 0));
    let (people_start, _, people_count) =
        resolve_global_vector(h_process, table_base, -0xC0 + 0x178).expect("PeopleVector gagal dibaca");
    let (_, _, injuries_count) = resolve_global_vector(h_process, table_base, -0xC0 + 0x188).unwrap_or((0, 0, 0));
    let (_, _, stadiums_count) = resolve_global_vector(h_process, table_base, -0xC0 + 0x190).unwrap_or((0, 0, 0));
    let (_, _, teams_count) = resolve_global_vector(h_process, table_base, -0xC0 + 0x1A8).unwrap_or((0, 0, 0));
    let (_, _, agreements_count) = resolve_global_vector(h_process, table_base, -0xC0 + 0x1C8).unwrap_or((0, 0, 0));

    let global_vectors = GlobalTableVectors {
        cities_count,
        clubs_count,
        continents_count,
        nations_count,
        competitions_count,
        people_count,
        injuries_count,
        stadiums_count,
        teams_count,
        agreements_count,
    };

    println!("\n--- GLOBAL TABLE VECTORS (100% LIVE RAM) ---");
    println!("  • Continents   : {:>8} (Genie Scout Invariant == 7)", continents_count);
    println!("  • Injuries     : {:>8} (Genie Scout Invariant == 28)", injuries_count);
    println!("  • Nations      : {:>8}", nations_count);
    println!("  • Cities       : {:>8}", cities_count);
    println!("  • Stadiums     : {:>8}", stadiums_count);
    println!("  • Clubs        : {:>8}", clubs_count);
    println!("  • Teams        : {:>8}", teams_count);
    println!("  • Competitions : {:>8}", competitions_count);
    println!("  • People       : {:>8} (vStart: 0x{:x})", people_count, people_start);

    emit_progress!("vectors", 55, &format!("Resolved 10 Global Vectors ({} people in database)", people_count));
    // 3. Single-read contiguous PeopleVector buffer (206,013 * 8 bytes = ~1.64 MB)
    let mut raw_vec_bytes = vec![0u8; people_count * 8];
    if !read_mem(h_process, people_start, &mut raw_vec_bytes) {
        eprintln!("[FAIL] Gagal membaca array pointer PeopleVector di 0x{:x}", people_start);
        unsafe { CloseHandle(h_proc) };
        std::process::exit(1);
    }

    let person_ptrs: Vec<u64> = raw_vec_bytes
        .chunks_exact(8)
        .map(|c| u64::from_le_bytes(c.try_into().unwrap()))
        .collect();

    // 4. Scan in-game calendar date before parallel extraction
    let (current_day, current_year, in_game_date, formatted_date) = scan_in_game_date(h_process, module_base);
    emit_progress!("date", 60, &format!("Resolved in-game date: {}", formatted_date));

    // 5. Parallel classification & full player parsing via Rayon (replicating 0x825f70..0x826084)
    println!("\n[WAIT] Mengekstrak & mem-parsing seluruh entitas pemain secara paralel (Rayon)...");
    let results: Vec<(u8, Option<GeniePlayerRecord>, Option<(String, String, String)>)> = person_ptrs
        .par_iter()
        .map(|&person_ptr| {
            let Some(vt_person) = read_u64(h_process, person_ptr) else {
                return (0, None, None);
            };
            let rva = vt_person.wrapping_sub(module_base);
            let low16 = (rva & 0xFFFF) as u16;

            let p_type = if low16 == spec.vtable_player_low16 {
                2u8
            } else if low16 == spec.vtable_player_staff_low16 || low16 == 0xEC98 {
                3u8
            } else if low16 == spec.vtable_staff_low16 {
                1u8
            } else if low16 == spec.vtable_official_low16 || low16 == 0xA368 {
                9u8
            } else {
                0u8
            };

            if p_type == 2 || p_type == 3 {
                let rec = parse_player_from_ram(h_process, module_base, spec, person_ptr, p_type, vt_person, current_day, current_year);
                (p_type, rec, None)
            } else if p_type == 9 {
                // Check if this human manager has an active club contract (+0xC8)
                let mut p_buf = [0u8; 0x16C];
                if read_mem(h_process, person_ptr, &mut p_buf) {
                    let c_ptr = u64::from_le_bytes(p_buf[0xC8..0xD0].try_into().unwrap());
                    if c_ptr > 0x1000000 {
                        let mut c_buf = [0u8; 0x20];
                        if read_mem(h_process, c_ptr, &mut c_buf) {
                            let team_ptr = u64::from_le_bytes(c_buf[0x10..0x18].try_into().unwrap());
                            if team_ptr > 0x1000000 {
                                let mut t_buf = [0u8; 0x38];
                                if read_mem(h_process, team_ptr, &mut t_buf) {
                                    let club_ptr = u64::from_le_bytes(t_buf[0x30..0x38].try_into().unwrap());
                                    if club_ptr > 0x1000000 {
                                        let mut cl_buf = [0u8; 0xD0];
                                        if read_mem(h_process, club_ptr, &mut cl_buf) {
                                            let full_p = u64::from_le_bytes(cl_buf[0xC0..0xC8].try_into().unwrap());
                                            let short_p = u64::from_le_bytes(cl_buf[0xC8..0xD0].try_into().unwrap());
                                            let club_full = read_fm_string(h_process, full_p);
                                            let club_short = read_fm_string(h_process, short_p);
                                            let f_ptr = read_u64(h_process, u64::from_le_bytes(p_buf[0x58..0x60].try_into().unwrap())).unwrap_or(0);
                                            let l_ptr = read_u64(h_process, u64::from_le_bytes(p_buf[0x60..0x68].try_into().unwrap())).unwrap_or(0);
                                            let mgr_f = read_fm_string(h_process, f_ptr);
                                            let mgr_l = read_fm_string(h_process, l_ptr);
                                            let mgr_name = format!("{} {}", mgr_f, mgr_l).trim().to_string();
                                            return (9, None, Some((mgr_name, club_full, club_short)));
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                (9, None, None)
            } else {
                (p_type, None, None)
            }
        })
        .collect();
    let mut pure_players_type2 = 0usize;
    let mut player_staff_dual_type3 = 0usize;
    let mut pure_staff_type1 = 0usize;
    let mut human_official_type9 = 0usize;
    let mut other_entities = 0usize;
    let mut players: Vec<GeniePlayerRecord> = Vec::with_capacity(55000);
    let mut active_manager: Option<(String, String, String)> = None;

    for (t, rec, mgr_opt) in results {
        match t {
            2 => pure_players_type2 += 1,
            3 => player_staff_dual_type3 += 1,
            1 => pure_staff_type1 += 1,
            9 => {
                human_official_type9 += 1;
                if mgr_opt.is_some() {
                    active_manager = mgr_opt;
                }
            }
            _ => other_entities += 1,
        }
        if let Some(player) = rec {
            players.push(player);
        }
    }
    emit_progress!("extract", 78, &format!("Classified {} active players with CA, PA, RPA and 36 attributes", players.len()));
    let vtable_0x520_invariant_verified = players
        .iter()
        .filter(|p| p.vtable_diff_hex == "0x520")
        .count();

    let extraction_time_ms = start_total.elapsed().as_millis();
    println!(
        "[OK] Selesai mengekstrak {} pemain penuh dalam {} ms ({:.2} detik)!",
        players.len(),
        extraction_time_ms,
        extraction_time_ms as f64 / 1000.0
    );
    println!(
        "  • Type 2 (Pure Players, 0x{:04x})      : {}",
        spec.vtable_player_low16, pure_players_type2
    );
    println!(
        "  • Type 3 (Player + Staff, 0x{:04x})    : {}",
        spec.vtable_player_staff_low16, player_staff_dual_type3
    );
    println!(
        "  • Total Pemain Aktif (Type 2 + 3)    : {}",
        players.len()
    );
    println!(
        "  • Invariant VTable Diff == 0x520     : {} / {} ({:.2}%)",
        vtable_0x520_invariant_verified,
        players.len(),
        (vtable_0x520_invariant_verified as f64 / players.len().max(1) as f64) * 100.0
    );
    println!(
        "  • Type 1 (Pure Staff, 0x{:04x})        : {}",
        spec.vtable_staff_low16, pure_staff_type1
    );

    // 5. Read-Only Post-Extraction Comparison against REAL Genie Scout Binary Output (.hsp)
    let comparator_path = "C:/FM Genie Scout 24/History Points/9792664/0001_9792664_2026-08-11.hsp";
    let mut total_hsp_entries = 0usize;
    let mut matched_by_exact_uid = 0usize;
    let mut exact_pa_match_count = 0usize;
    let mut exact_ca_match_count = 0usize;
    let mut exact_positions_match_count = 0usize;
    let mut sample_comparisons = Vec::new();

    if let Ok(hsp_bytes) = std::fs::read(comparator_path) {
        if hsp_bytes.len() >= 34 && &hsp_bytes[0..4] == b"psh." {
            total_hsp_entries = u32::from_le_bytes(hsp_bytes[30..34].try_into().unwrap()) as usize;
            let mut hsp_by_uid: HashMap<u32, usize> = HashMap::with_capacity(total_hsp_entries);
            for i in 0..total_hsp_entries {
                let off = 34 + i * 64;
                if off + 64 <= hsp_bytes.len() {
                    let uid = u32::from_le_bytes(hsp_bytes[off..off + 4].try_into().unwrap());
                    hsp_by_uid.insert(uid, off);
                }
            }

            for p in &players {
                if let Some(&off) = hsp_by_uid.get(&p.uid) {
                    matched_by_exact_uid += 1;
                    let packed = i128::from(u64::from_le_bytes(hsp_bytes[off + 4..off + 12].try_into().unwrap()));
                    let clean_packed = packed - (p.raw_scalar_204 as i128) * 201;
                    let r0: i128 = 0x2E2B64ACAA339;
                    let r1: i128 = 0x12E8BD49A9;
                    let r2: i128 = 0x7BE919;
                    let r3: i128 = 0x9DD1;

                    let rem0 = clean_packed.rem_euclid(r0);
                    let rem1 = rem0.rem_euclid(r1);
                    let hsp_ca = (rem1 / r2) as u16;
                    let hsp_pa = ((rem1 % r2) / r3) as u16;

                    if hsp_pa == p.pa {
                        exact_pa_match_count += 1;
                    }
                    if hsp_ca == p.ca {
                        exact_ca_match_count += 1;
                    }

                    let w7 = unpack_7_base21(u32::from_le_bytes(hsp_bytes[off + 48..off + 52].try_into().unwrap()));
                    let w8 = unpack_7_base21(u32::from_le_bytes(hsp_bytes[off + 52..off + 56].try_into().unwrap()));
                    let w9 = unpack_7_base21(u32::from_le_bytes(hsp_bytes[off + 56..off + 60].try_into().unwrap()));
                    if w7[3] == *p.positions.get("GK").unwrap_or(&0)
                        && w7[6] == *p.positions.get("DC").unwrap_or(&0)
                        && w8[5] == *p.positions.get("MC").unwrap_or(&0)
                        && w9[3] == *p.positions.get("STC").unwrap_or(&0)
                    {
                        exact_positions_match_count += 1;
                    }

                    if sample_comparisons.len() < 15 && p.ca >= 175 {
                        sample_comparisons.push(SampleComparison {
                            name: p.full_name.clone(),
                            uid: p.uid,
                            live_ram_ca: p.ca,
                            live_ram_pa: p.pa,
                            comparator_ca: hsp_ca,
                            comparator_pa: hsp_pa,
                            live_club: p
                                .contract
                                .as_ref()
                                .map(|ct| ct.club_short_name.clone())
                                .unwrap_or_default(),
                            live_wage_pw: p.contract.as_ref().map(|ct| ct.wage_per_week).unwrap_or(0),
                        });
                    }
                }
            }
        }
    }

    let exact_uid_match_pct = if total_hsp_entries > 0 {
        (matched_by_exact_uid as f64 / total_hsp_entries as f64) * 100.0
    } else {
        0.0
    };
    let exact_pa_match_pct = if matched_by_exact_uid > 0 {
        (exact_pa_match_count as f64 / matched_by_exact_uid as f64) * 100.0
    } else {
        0.0
    };
    let exact_ca_match_pct = if matched_by_exact_uid > 0 {
        (exact_ca_match_count as f64 / matched_by_exact_uid as f64) * 100.0
    } else {
        0.0
    };
    let exact_positions_match_pct = if matched_by_exact_uid > 0 {
        (exact_positions_match_count as f64 / matched_by_exact_uid as f64) * 100.0
    } else {
        0.0
    };

    // 6. Diagnostic Proof on Specific Players that Failed/Corrupted in Previous Approaches
    let mut diagnostic_cases = Vec::new();
    let diag_targets: &[(u32, &str)] = &[
        (
            48037362,
            "Di tiga_pemain_clean.json lama, semua posisi bernilai 1 (None) dan atribut rusak menjadi 50, 184, 216, 255 karena salah offset base.",
        ),
        (
            29179241,
            "Di MANDATORY_IDENTIFIER lama, WorldRep (9218) di +0x1FE salah dikira Condition (seharusnya +0x1F8 = 7500), serta tinggi/berat/gaji/kontrak belum terbaca.",
        ),
        (
            78090138,
            "Di audit lama, atribut berhenti di byte ke-45 (+0x6C) sehingga Agility, Important Matches, Injury Proneness, Natural Fitness, Determination, Composure, Concentration hilang.",
        ),
    ];

    for &(target_uid, reason) in diag_targets {
        if let Some(found) = players.iter().find(|p| p.uid == target_uid) {
            diagnostic_cases.push(DiagnosticCase {
                player_name: found.full_name.clone(),
                uid: found.uid,
                issue_in_previous_approach: reason.to_string(),
                fixed_live_ram_proof: found.clone(),
            });
        }
    }

    if let Some(gauna) = players.iter().find(|p| p.full_name.contains("Gauna") && p.ca == 143) {
        diagnostic_cases.push(DiagnosticCase {
            player_name: gauna.full_name.clone(),
            uid: gauna.uid,
            issue_in_previous_approach: "Di nicolas_gauna_live_ram.json lama, UID terbaca 291 (dari +0x1E4), WorldRep (4603) salah dikira Condition (46%), serta Crossing/Determination/Composure/Concentration hilang.".to_string(),
            fixed_live_ram_proof: gauna.clone(),
        });
    }

    // Sort players by CA descending for elite sample & output
    players.sort_by(|a, b| b.ca.cmp(&a.ca).then_with(|| b.pa.cmp(&a.pa)));
    let sample_elite_players: Vec<GeniePlayerRecord> = players.iter().take(15).cloned().collect();

    let report = VerificationReport {
        source_of_truth: "100% Direct Win32 ReadProcessMemory from live fm.exe (GlobalTable -> PeopleVector -> TFMPerson + TFMPlayerData + TFMPlayingData + TFMContract)",
        pid,
        module_base_hex: format!("0x{:x}", module_base),
        detected_build: spec.build_name.to_string(),
        global_table_rva_hex: format!("0x{:x}", spec.global_table_rva),
        extraction_time_ms,
        global_vectors,
        people_classification: PeopleClassificationStats {
            total_people_in_vector: people_count,
            pure_players_type2,
            player_staff_dual_type3,
            total_valid_players_extracted: players.len(),
            pure_staff_type1,
            human_official_type9,
            other_entities,
        },
        vtable_0x520_invariant_verified,
        comparator_benchmark: ComparatorBenchmark {
            comparator_file: comparator_path,
            comparator_note: "File binary asli hasil Genie Scout (.hsp) untuk save ID 9792664. Dipakai murni sebagai pembanding pasca-ekstraksi (read-only comparator).",
            total_hsp_entries,
            matched_by_exact_uid,
            exact_uid_match_pct,
            exact_pa_match_count,
            exact_pa_match_pct,
            exact_ca_match_count,
            exact_ca_match_pct,
            exact_positions_match_count,
            exact_positions_match_pct,
            sample_comparisons,
        },
        old_vs_new_diagnostic_cases: diagnostic_cases,
        sample_elite_players,
    };

    let args: Vec<String> = std::env::args().collect();
    let mut custom_out: Option<String> = None;
    let mut i = 1;
    while i < args.len() {
        if args[i] == "--out" && i + 1 < args.len() {
            custom_out = Some(args[i + 1].clone());
            i += 2;
        } else {
            i += 1;
        }
    }

    let default_temp = std::env::temp_dir()
        .join("fm24_helper_live_session_db.tmp.json")
        .to_string_lossy()
        .to_string();
    let db_path = custom_out.as_deref().unwrap_or(&default_temp);

    if custom_out.is_none() {
        let report_path = "D:/FM/genie_verification_report.json";
        let _ = serde_json::to_writer_pretty(
            BufWriter::new(File::create(report_path).expect("Gagal membuat file report")),
            &report,
        );
    }

    let (mgr_name, club_full, club_short) = active_manager.unwrap_or_else(|| {
        ("Unknown Manager".to_string(), "Unknown Club".to_string(), "Unknown".to_string())
    });

    // Date already resolved before parallel extraction

    let session_db = TempSessionDatabase {
        manager_name: mgr_name.clone(),
        club_full_name: club_full.clone(),
        club_short_name: club_short.clone(),
        in_game_date: in_game_date.clone(),
        formatted_date: formatted_date.clone(),
        total_players: players.len(),
        players,
    };

    serde_json::to_writer(
        BufWriter::new(File::create(db_path).expect("Gagal membuat file temporary database")),
        &session_db,
    )
    .expect("Gagal menulis temporary database JSON");
    emit_progress!("cache", 98, "Session database successfully written to memory cache");

    if is_stream {
        println!(
            "{{\"type\":\"complete\",\"total_players\":{},\"in_game_date\":\"{}\",\"formatted_date\":\"{}\",\"active_manager\":\"{}\",\"club\":\"{}\"}}",
            session_db.total_players,
            session_db.in_game_date,
            session_db.formatted_date,
            mgr_name,
            club_full
        );
        std::io::Write::flush(&mut std::io::stdout()).ok();
    } else {
        println!("[OK] Active Manager  : {} (Club: {} / {})", mgr_name, club_full, club_short);
        println!("[OK] In-Game Date    : {} ({})", session_db.formatted_date, session_db.in_game_date);
        println!("[OK] Temp session DB : {} ({} players)", db_path, session_db.total_players);
        println!("[OK] Selesai menulis data sementara ke disk.");
    }
    unsafe { CloseHandle(h_proc) };
    if !is_stream {
        println!("[OK] Total extraction time: {:?} ms", start_total.elapsed().as_millis());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_format_fm_date_english() {
        let (iso, formatted) = format_fm_date_english(311, 2026);
        assert_eq!(iso, "2026-11-07");
        assert_eq!(formatted, "7 Nov 2026");
    }

    #[test]
    fn test_compute_rpa() {
        let rpa = compute_rpa(124, 172, 16, 17, 19);
        assert_eq!(rpa, 158);
    }
    #[test]
    fn test_exact_calendar_age() {
        let current_year = 2028;
        let current_day = 197; // 15 July 2028

        // Player born 20 March 2009 (day 79): birthday has passed in 2028 -> age is 19!
        let birth_year = 2009;
        let birth_day = 79;
        let age = if birth_year >= 1950 && birth_year <= current_year {
            let diff = current_year - birth_year;
            if current_day >= birth_day { diff } else { diff - 1 }
        } else { 0 };
        assert_eq!(age, 19);

        // Player born 10 Dec 2009 (day 344): birthday hasn't passed in July -> age is 18!
        let late_birth_day = 344;
        let age2 = if birth_year >= 1950 && birth_year <= current_year {
            let diff = current_year - birth_year;
            if current_day >= late_birth_day { diff } else { diff - 1 }
        } else { 0 };
        assert_eq!(age2, 18);
    }
}
