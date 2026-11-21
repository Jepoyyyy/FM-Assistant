use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use super::calendar::{
    calculate_season, compute_loan_end_options, format_fm_date_english, resolve_live_date,
    LoanEndDateOption,
};
use super::driver::ProcessHandle;
use super::modifier::resolve_live_player_ptrs;
use super::player_parser::{extract_single_player, POSITIONS_NAMES};
use super::types::{
    LiveTransferState, LoanTransferPayload, PermanentTransferPayload, PlayerRecord,
    PlayingTimeOption, TransferActionResult,
};

const MIN_VALID_PTR: u64 = 0x100_0000;
const MAX_VALID_PTR: u64 = 0x7FFF_FFFF_FFFF;
const LOAN_CONTRACT_SIZE: usize = 0xE8;
const LOAN_CONTRACT_VTABLE_FALLBACK_RVA: u64 = 0x5C7_8638;
const FULL_TRANSFER_OFFER_VTABLE_FALLBACK_RVA: u64 = 0x5C8_5388;
const LOAN_OFFER_VTABLE_FALLBACK_RVA: u64 = 0x5A8_6988;
const TRANSFER_MANAGER_OFFSET: u64 = 0x637_4650;
const FULL_TRANSFER_OFFER_SIZE: usize = 0xD0;
const LOAN_OFFER_SIZE: usize = 0xD0;
const STATS_MASTER_BUFFER_SIZE: usize = 0x1E0;
const MAX_SQUAD_SLOTS: usize = 512;

const CLUB_FIN_MONTH_BOUGHT_OFF: u64 = 0x2A4;
const CLUB_FIN_MONTH_SOLD_OFF: u64 = 0x334;
const CLUB_FIN_SEASON_BOUGHT_OFF: u64 = 0x4D4;
const CLUB_FIN_SEASON_SOLD_OFF: u64 = 0x564;
const PAST_TRANSFER_SIZE: usize = 0xB0;
const NTC_VTABLE_FALLBACK_RVA: u64 = 0x5A6_CD98;
const NTC_NATION_UID_OFF: u64 = 0x00C;
const NTC_PAST_TRANSFER_VEC_OFF: u64 = 0x138;
const NTC_NATION_PTR_OFF: u64 = 0x170;
const PERSON_PREV_CLUB_OFF: u64 = 0x138;
const CONTRACT_START_DATE_OFF: u64 = 0x3C;
const CONTRACT_JOINED_DATE_OFF: u64 = 0x44;

fn is_valid_ptr(ptr: u64) -> bool {
    (MIN_VALID_PTR..=MAX_VALID_PTR).contains(&ptr)
}

#[derive(Debug, Clone)]
struct SquadVecBackup {
    team_ptr: u64,
    orig_start: u64,
    orig_end: u64,
    orig_cap: u64,
    orig_bytes: Vec<u8>,
}

#[derive(Debug, Clone)]
struct FinanceBackup {
    fin_ptr: u64,
    orig_bank: i32,
    orig_tb: Option<i32>,
    orig_month_bought: Option<i32>,
    orig_season_bought: Option<i32>,
    orig_month_sold: Option<i32>,
    orig_season_sold: Option<i32>,
}

#[derive(Debug, Clone)]
struct PastTransferBackup {
    vec_addr: u64,
    orig_vs: u64,
    orig_ve: u64,
    orig_vc: u64,
    reallocated: bool,
}

#[derive(Debug, Clone)]
struct InjectedOfferBackup {
    vector_offset: u64, // 0x020 or 0x038
    offer_ptr: u64,
}

#[derive(Debug, Clone)]
struct StatsMasterBackup {
    stats_ptr: u64,
    orig_bytes: Vec<u8>,
}

#[derive(Debug, Clone)]
struct TransferUndoSnapshot {
    uid: u32,
    person_ptr: u64,
    pd_base: u64,
    contract_ptr: Option<u64>,
    orig_contract_team: Option<u64>,
    orig_pd130: u64,
    orig_pd138: u64,
    orig_pd140: u64,
    orig_sub_d0_ptr: u64,
    orig_sub_d0_slot0: Option<u64>,
    squad_backups: Vec<SquadVecBackup>,
    finance_backups: Vec<FinanceBackup>,
    injected_offer: Option<InjectedOfferBackup>,
    stats_backup: Option<StatsMasterBackup>,
    orig_prev_club_ptr: Option<(u64, u64)>,
    orig_contract_start_date: Option<(u64, [u8; 4])>,
    orig_contract_joined_date: Option<(u64, [u8; 4])>,
    past_transfer_backups: Vec<PastTransferBackup>,
}

static TRANSFER_UNDO_STACK: OnceLock<Mutex<HashMap<u32, TransferUndoSnapshot>>> = OnceLock::new();
static LOAN_VTABLE_CACHE: OnceLock<Mutex<Option<(u32, u64)>>> = OnceLock::new();
static FULL_TRANSFER_OFFER_VTABLE_CACHE: OnceLock<Mutex<Option<(u32, u64)>>> = OnceLock::new();
static LOAN_OFFER_VTABLE_CACHE: OnceLock<Mutex<Option<(u32, u64)>>> = OnceLock::new();

fn undo_stack() -> &'static Mutex<HashMap<u32, TransferUndoSnapshot>> {
    TRANSFER_UNDO_STACK.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn has_transfer_undo(uid: u32) -> bool {
    undo_stack()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .contains_key(&uid)
}

// ---------------------------------------------------------------------------
// Pure Functions (Unit-Tested)
// ---------------------------------------------------------------------------

pub fn playing_time_options_for_player(is_goalkeeper: bool) -> Vec<PlayingTimeOption> {
    if is_goalkeeper {
        vec![
            PlayingTimeOption { code: 0x01, label: "Star Player".to_string(), category: "goalkeeper".to_string() },
            PlayingTimeOption { code: 0x02, label: "Important Player".to_string(), category: "goalkeeper".to_string() },
            PlayingTimeOption { code: 0x0F, label: "First-Choice Goalkeeper".to_string(), category: "goalkeeper".to_string() },
            PlayingTimeOption { code: 0x14, label: "Backup Goalkeeper".to_string(), category: "goalkeeper".to_string() },
            PlayingTimeOption { code: 0x15, label: "Cup Goalkeeper".to_string(), category: "goalkeeper".to_string() },
            PlayingTimeOption { code: 0x10, label: "Emergency Backup".to_string(), category: "goalkeeper".to_string() },
            PlayingTimeOption { code: 0x0A, label: "Breakthrough Prospect".to_string(), category: "goalkeeper".to_string() },
            PlayingTimeOption { code: 0x0B, label: "Future Prospect".to_string(), category: "goalkeeper".to_string() },
            PlayingTimeOption { code: 0x0D, label: "Youngster".to_string(), category: "goalkeeper".to_string() },
        ]
    } else {
        vec![
            PlayingTimeOption { code: 0x01, label: "Star Player".to_string(), category: "outfield".to_string() },
            PlayingTimeOption { code: 0x02, label: "Important Player".to_string(), category: "outfield".to_string() },
            PlayingTimeOption { code: 0x03, label: "Regular Starter".to_string(), category: "outfield".to_string() },
            PlayingTimeOption { code: 0x04, label: "Squad Player".to_string(), category: "outfield".to_string() },
            PlayingTimeOption { code: 0x07, label: "Impact Sub".to_string(), category: "outfield".to_string() },
            PlayingTimeOption { code: 0x0A, label: "Breakthrough Prospect".to_string(), category: "outfield".to_string() },
            PlayingTimeOption { code: 0x0B, label: "Future Prospect".to_string(), category: "outfield".to_string() },
            PlayingTimeOption { code: 0x0D, label: "Youngster".to_string(), category: "outfield".to_string() },
            PlayingTimeOption { code: 0x16, label: "Fringe Player".to_string(), category: "outfield".to_string() },
        ]
    }
}

pub fn is_valid_playing_time_code(code: u8, is_goalkeeper: bool) -> bool {
    playing_time_options_for_player(is_goalkeeper)
        .iter()
        .any(|o| o.code == code)
}

#[allow(clippy::too_many_arguments)]
pub fn build_loan_contract_bytes(
    vtable: u64,
    person_ptr: u64,
    loan_team_ptr: u64,
    actual_wage: i32,
    playing_monthly_fee: i32,
    unused_monthly_fee: i32,
    agreed_playing_time: u8,
    start_day: u16,
    start_year: u16,
    end_day: u16,
    end_year: u16,
) -> [u8; LOAN_CONTRACT_SIZE] {
    let mut buf = [0u8; LOAN_CONTRACT_SIZE];
    buf[0x00..0x08].copy_from_slice(&vtable.to_le_bytes());
    buf[0x08..0x10].copy_from_slice(&person_ptr.to_le_bytes());
    buf[0x10..0x18].copy_from_slice(&loan_team_ptr.to_le_bytes());
    buf[0x18..0x1C].copy_from_slice(&actual_wage.to_le_bytes());
    buf[0x1C..0x20].copy_from_slice(&[0x01, 0x00, 0x00, 0x00]);
    buf[0x34..0x3C].copy_from_slice(&[0xFF; 8]);
    buf[0x3C..0x3E].copy_from_slice(&start_day.to_le_bytes());
    buf[0x3E..0x40].copy_from_slice(&start_year.to_le_bytes());
    buf[0x40..0x42].copy_from_slice(&end_day.to_le_bytes());
    buf[0x42..0x44].copy_from_slice(&end_year.to_le_bytes());
    buf[0x44..0x46].copy_from_slice(&start_day.to_le_bytes());
    buf[0x46..0x48].copy_from_slice(&start_year.to_le_bytes());
    buf[0x48..0x4C].copy_from_slice(&[0x01, 0x00, 0x6C, 0x07]);
    buf[0x4C] = agreed_playing_time;
    buf[0x4D] = 0x00;
    buf[0x4E] = agreed_playing_time;
    buf[0x4F] = 0x00;
    buf[0x50..0x5C].copy_from_slice(&[0x00, 0x00, 0x64, 0x00, 0x14, 0xFF, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    // +0x60..+0x80 remain 0
    buf[0x80..0x88].copy_from_slice(&[0xCC, 0x63, 0x01, 0x00, 0x6C, 0x07, 0x00, 0x00]);
    buf[0x88..0x98].copy_from_slice(&[0xFF; 16]);
    buf[0x98..0xA0].copy_from_slice(&[0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    // +0xA0..+0xA8 remain 0
    buf[0xA8..0xB4].copy_from_slice(&[0xFF; 12]);
    buf[0xB4..0xB8].copy_from_slice(&playing_monthly_fee.to_le_bytes());
    buf[0xB8..0xBC].copy_from_slice(&unused_monthly_fee.to_le_bytes());
    buf[0xBC..0xC0].copy_from_slice(&actual_wage.to_le_bytes());
    buf[0xC0..0xCC].copy_from_slice(&[0xFF; 12]);
    buf[0xCC..0xD4].copy_from_slice(&[0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x00]);
    buf[0xD4..0xE8].copy_from_slice(&[
        0x00, 0x00, 0xFF, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xFF,
        0x00, 0x00, 0x00, 0x00, 0xFF, 0xFF, 0x00, 0x00, 0x00, 0x00,
    ]);
    buf
}

pub fn build_full_transfer_offer_bytes(
    vtable: u64,
    person_ptr: u64,
    buy_team_ptr: u64,
    sell_team_ptr: u64,
    transfer_fee: i32,
    day_of_year: u16,
    year: u16,
) -> [u8; FULL_TRANSFER_OFFER_SIZE] {
    let mut buf = [0u8; FULL_TRANSFER_OFFER_SIZE];
    buf[0x00..0x08].copy_from_slice(&vtable.to_le_bytes());
    buf[0x08..0x0C].copy_from_slice(&[0x01, 0x00, 0x00, 0x00]);
    // +0x0C..+0x30 zeros
    buf[0x30..0x38].copy_from_slice(&person_ptr.to_le_bytes());
    buf[0x38..0x40].copy_from_slice(&buy_team_ptr.to_le_bytes());
    buf[0x40..0x48].copy_from_slice(&buy_team_ptr.to_le_bytes());
    buf[0x48..0x50].copy_from_slice(&sell_team_ptr.to_le_bytes());
    buf[0x50..0x54].copy_from_slice(&transfer_fee.to_le_bytes());
    buf[0x54..0x58].copy_from_slice(&[0xFF, 0x00, 0x00, 0x00]);
    buf[0x58..0x5C].copy_from_slice(&[0x0D, 0xB3, 0x01, 0x00]);
    buf[0x5C..0x64].copy_from_slice(&[0xFF; 8]);
    buf[0x64..0x68].copy_from_slice(&[0x01, 0x00, 0x6C, 0x07]);
    // DateStructs:
    // +0x68 Completed Date: [dayOfYear (9-bit), year]
    buf[0x68..0x6A].copy_from_slice(&day_of_year.to_le_bytes());
    buf[0x6A..0x6C].copy_from_slice(&year.to_le_bytes());
    // +0x6C Bid Date: set to active day/year
    buf[0x6C..0x6E].copy_from_slice(&day_of_year.to_le_bytes());
    buf[0x6E..0x70].copy_from_slice(&year.to_le_bytes());
    // +0x70 Deadline: set to active day/year
    buf[0x70..0x72].copy_from_slice(&day_of_year.to_le_bytes());
    buf[0x72..0x74].copy_from_slice(&year.to_le_bytes());
    // +0x74..+0x78: 4-byte DateStruct (day_of_year, year)
    buf[0x74..0x76].copy_from_slice(&day_of_year.to_le_bytes());
    buf[0x76..0x78].copy_from_slice(&year.to_le_bytes());
    buf[0x78..0x80].copy_from_slice(&[0x02, 0x00, 0x00, 0x14, 0x00, 0x00, 0x00, 0x00]);
    buf[0x80..0x88].copy_from_slice(&[0x42, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00]);
    buf[0x88..0x90].copy_from_slice(&[0x01, 0x01, 0x00, 0xFF, 0x00, 0x01, 0x00, 0x00]);
    // +0x90..+0xD0 remain zeros
    buf
}

pub fn build_past_transfer_bytes(
    person_ptr: u64,
    player_nation_ptr: u64,
    dest_team_ptr: u64,
    src_senior_team_ptr: u64,
    dest_comp_ptr: u64,
    src_comp_ptr: u64,
    day_of_year: u16,
    year: u16,
    fee_gbp: i32,
    age_u8: u8,
) -> [u8; PAST_TRANSFER_SIZE] {
    let mut buf = [0u8; PAST_TRANSFER_SIZE];
    buf[0x00..0x08].copy_from_slice(&person_ptr.to_le_bytes());
    buf[0x08..0x10].copy_from_slice(&player_nation_ptr.to_le_bytes());
    buf[0x10..0x18].copy_from_slice(&dest_team_ptr.to_le_bytes());
    buf[0x18..0x20].copy_from_slice(&src_senior_team_ptr.to_le_bytes());
    buf[0x20..0x28].copy_from_slice(&dest_comp_ptr.to_le_bytes());
    buf[0x28..0x30].copy_from_slice(&src_comp_ptr.to_le_bytes());
    buf[0x60..0x62].copy_from_slice(&day_of_year.to_le_bytes());
    buf[0x62..0x64].copy_from_slice(&year.to_le_bytes());
    buf[0x70..0x74].copy_from_slice(&fee_gbp.to_le_bytes());
    for off in [0x74usize, 0x78, 0x7C, 0x80, 0x84] {
        buf[off..off + 4].copy_from_slice(&(-1i32).to_le_bytes());
    }
    buf[0x8C..0x90].copy_from_slice(&0x0000_00FFu32.to_le_bytes());
    buf[0x90..0x94].copy_from_slice(&0x10u32.to_le_bytes());
    buf[0x98..0x9C].copy_from_slice(&0x02u32.to_le_bytes());
    buf[0xA0..0xA8].copy_from_slice(&[age_u8, 0x02, 0x01, 0, 0, 0, 0, 0]);
    buf
}

pub fn compute_finance_ledger_delta(orig_month: i32, orig_season: i32, fee: i32) -> (i32, i32) {
    let pos_fee = fee.max(0);
    (orig_month.saturating_add(pos_fee), orig_season.saturating_add(pos_fee))
}

pub fn compute_player_age_u8(birth_day: u16, birth_year: u16, cur_day: u16, cur_year: u16) -> u8 {
    if !(1950..=2050).contains(&birth_year) || cur_year <= birth_year {
        return 22;
    }
    let b_doy = birth_day & 0x01FF;
    let c_doy = cur_day & 0x01FF;
    let mut age = (cur_year - birth_year) as i32;
    if c_doy < b_doy {
        age -= 1;
    }
    age.clamp(15, 50) as u8
}

pub fn build_loan_offer_bytes(
    vtable: u64,
    person_ptr: u64,
    buy_team_ptr: u64,
    sell_team_ptr: u64,
    day_of_year: u16,
    year: u16,
) -> [u8; LOAN_OFFER_SIZE] {
    let mut buf = [0u8; LOAN_OFFER_SIZE];
    buf[0x00..0x08].copy_from_slice(&vtable.to_le_bytes());
    buf[0x08..0x0C].copy_from_slice(&[0x01, 0x00, 0x00, 0x00]);
    // +0x0C..+0x30 zeros
    buf[0x30..0x38].copy_from_slice(&person_ptr.to_le_bytes());
    buf[0x38..0x40].copy_from_slice(&buy_team_ptr.to_le_bytes());
    buf[0x40..0x48].copy_from_slice(&buy_team_ptr.to_le_bytes());
    buf[0x48..0x50].copy_from_slice(&sell_team_ptr.to_le_bytes());
    buf[0x50..0x54].copy_from_slice(&[0x00, 0x00, 0x00, 0x00]);
    buf[0x54..0x58].copy_from_slice(&[0x00, 0x00, 0x00, 0x00]);
    buf[0x58..0x5C].copy_from_slice(&[0x35, 0xBB, 0x01, 0x00]);
    buf[0x5C..0x64].copy_from_slice(&[0xFF; 8]);
    buf[0x64..0x68].copy_from_slice(&[0x01, 0x00, 0x6C, 0x07]);
    // DateStructs:
    buf[0x68..0x6A].copy_from_slice(&day_of_year.to_le_bytes());
    buf[0x6A..0x6C].copy_from_slice(&year.to_le_bytes());
    buf[0x6C..0x6E].copy_from_slice(&day_of_year.to_le_bytes());
    buf[0x6E..0x70].copy_from_slice(&year.to_le_bytes());
    buf[0x70..0x72].copy_from_slice(&day_of_year.to_le_bytes());
    buf[0x72..0x74].copy_from_slice(&year.to_le_bytes());
    // +0x74..+0x78: 4-byte DateStruct (day_of_year, year)
    buf[0x74..0x76].copy_from_slice(&day_of_year.to_le_bytes());
    buf[0x76..0x78].copy_from_slice(&year.to_le_bytes());
    buf[0x88..0x90].copy_from_slice(&[0x01, 0x00, 0x02, 0xFF, 0x00, 0x01, 0x00, 0x00]);
    // +0x90..+0xD0 remain zeros
    buf
}

pub fn compute_squad_vec_remove(entries: &[u64], target_pd: u64) -> (Vec<u64>, bool) {
    let mut filtered = Vec::with_capacity(entries.len());
    let mut removed = false;
    for &entry in entries {
        if entry == target_pd {
            removed = true;
        } else {
            filtered.push(entry);
        }
    }
    (filtered, removed)
}

pub fn compute_squad_vec_add(entries: &[u64], cap: usize, target_pd: u64) -> (Vec<u64>, bool) {
    if entries.contains(&target_pd) {
        return (entries.to_vec(), false);
    }
    let mut next = entries.to_vec();
    next.push(target_pd);
    let needs_realloc = next.len() > cap;
    (next, needs_realloc)
}

pub fn compute_finance_settlement(
    buyer_bank: i32,
    seller_bank: i32,
    buyer_tb: Option<i32>,
    seller_tb: Option<(i32, i32)>,
    fee: i32,
) -> (i32, i32, Option<i32>, Option<i32>) {
    let new_buyer_bank = buyer_bank.saturating_sub(fee);
    let new_seller_bank = seller_bank.saturating_add(fee);
    let new_buyer_tb = buyer_tb.map(|tb| tb.saturating_sub(fee).max(0));
    let new_seller_tb = seller_tb.map(|(tb, pct_raw)| {
        let pct = pct_raw.clamp(0, 100) as i64;
        let bonus = ((fee as i64 * pct) / 100).clamp(i32::MIN as i64, i32::MAX as i64) as i32;
        tb.saturating_add(bonus)
    });
    (new_buyer_bank, new_seller_bank, new_buyer_tb, new_seller_tb)
}

pub fn validate_permanent_transfer_input(
    src_club_ptr: u64,
    dest_club_ptr: u64,
    is_on_loan: bool,
    fee: i32,
) -> Result<(), String> {
    if !is_valid_ptr(src_club_ptr) {
        return Err("Player has no active club contract".to_string());
    }
    if !is_valid_ptr(dest_club_ptr) {
        return Err("Invalid destination club pointer".to_string());
    }
    if dest_club_ptr == src_club_ptr {
        return Err("Destination club must be different from current club".to_string());
    }
    if is_on_loan {
        return Err("Player is currently on loan — end the active loan before permanent transfer".to_string());
    }
    if fee < 0 {
        return Err("Transfer fee cannot be negative".to_string());
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn validate_loan_transfer_input(
    parent_club_ptr: u64,
    dest_club_ptr: u64,
    is_on_loan: bool,
    playing_monthly_fee: i32,
    unused_monthly_fee: i32,
    agreed_playing_time: u8,
    is_goalkeeper: bool,
    loan_end_option: &str,
    live_date: Option<(u16, u16)>,
) -> Result<LoanEndDateOption, String> {
    if !is_valid_ptr(parent_club_ptr) {
        return Err("Player has no active parent club contract".to_string());
    }
    if !is_valid_ptr(dest_club_ptr) {
        return Err("Invalid destination club pointer".to_string());
    }
    if dest_club_ptr == parent_club_ptr {
        return Err("Loan destination club must be different from parent club".to_string());
    }
    if is_on_loan {
        return Err("Player is already on loan — end the active loan first".to_string());
    }
    if playing_monthly_fee < 0 || unused_monthly_fee < 0 {
        return Err("Loan monthly fees cannot be negative".to_string());
    }
    if !is_valid_playing_time_code(agreed_playing_time, is_goalkeeper) {
        return Err(format!(
            "Invalid agreed playing time code 0x{:02X} for {}",
            agreed_playing_time,
            if is_goalkeeper { "goalkeeper" } else { "outfield player" }
        ));
    }
    let (day, yr) = live_date.ok_or_else(|| {
        "Live in-game date is dataUndefine — cannot execute loan without verified calendar date".to_string()
    })?;
    let options = compute_loan_end_options(day, yr);
    options
        .into_iter()
        .find(|o| o.id == loan_end_option)
        .ok_or_else(|| {
            if loan_end_option == "winter_window" {
                "Winter Transfer Window (30 January) is unavailable for the current in-game date".to_string()
            } else {
                format!("Invalid loan_end_option: {}", loan_end_option)
            }
        })
}

// ---------------------------------------------------------------------------
// Live Win32 Memory Helpers
// ---------------------------------------------------------------------------

pub fn is_full_club_finance(driver: &ProcessHandle, fin_ptr: u64) -> bool {
    if !is_valid_ptr(fin_ptr) {
        return false;
    }
    let vt = match driver.read_u64(fin_ptr) {
        Some(v) => v,
        None => return false,
    };
    let q40 = match driver.read_u64(fin_ptr + 0x40) {
        Some(v) => v,
        None => return false,
    };
    (vt & 0xFFFF) == 0x4048 && q40 != vt
}

pub fn read_club_name(driver: &ProcessHandle, club_ptr: u64) -> String {
    if !is_valid_ptr(club_ptr) {
        return "Free Agent".to_string();
    }
    let short = driver
        .read_u64(club_ptr + 0xC8)
        .map(|p| driver.read_fm_string(p))
        .unwrap_or_default();
    if !short.trim().is_empty() {
        return short;
    }
    let full = driver
        .read_u64(club_ptr + 0xC0)
        .map(|p| driver.read_fm_string(p))
        .unwrap_or_default();
    if !full.trim().is_empty() {
        return full;
    }
    format!("Club 0x{:X}", club_ptr)
}

pub fn read_team_club_info(driver: &ProcessHandle, team_ptr: u64) -> (u64, String) {
    if !is_valid_ptr(team_ptr) {
        return (0, "Free Agent".to_string());
    }
    let club_ptr = driver.read_u64(team_ptr + 0x30).unwrap_or(0);
    if !is_valid_ptr(club_ptr) {
        return (0, "Free Agent".to_string());
    }
    let name = read_club_name(driver, club_ptr);
    (club_ptr, name)
}

pub fn resolve_club_first_team(driver: &ProcessHandle, club_ptr: u64) -> Result<u64, String> {
    if !is_valid_ptr(club_ptr) {
        return Err("Invalid club pointer".to_string());
    }
    let vs = driver
        .read_u64(club_ptr + 0x018)
        .ok_or_else(|| "Failed to read CLUB+0x018 TeamsVec start".to_string())?;
    let ve = driver
        .read_u64(club_ptr + 0x020)
        .ok_or_else(|| "Failed to read CLUB+0x020 TeamsVec end".to_string())?;
    if !is_valid_ptr(vs) || ve < vs || (ve - vs) < 8 || (ve - vs) % 8 != 0 {
        return Err("Invalid CLUB+0x018 TeamsVec bounds".to_string());
    }
    let team0 = driver
        .read_u64(vs)
        .ok_or_else(|| "Failed to read TeamsVec[0]".to_string())?;
    if !is_valid_ptr(team0) {
        return Err("Invalid TeamsVec[0] pointer".to_string());
    }
    if driver.read_u64(team0 + 0x30) != Some(club_ptr) {
        return Err("TeamsVec[0]+0x30 does not point back to club_ptr".to_string());
    }
    Ok(team0)
}

fn read_rtti_class_name(driver: &ProcessHandle, obj_ptr: u64, module_base: u64) -> Option<String> {
    let vt = driver.read_u64(obj_ptr)?;
    if !is_valid_ptr(vt) {
        return None;
    }
    let col = driver.read_u64(vt.checked_sub(8)?)?;
    if !is_valid_ptr(col) {
        return None;
    }
    let td_rva = driver.read_u32(col + 0x0C)? as u64;
    let td = module_base.checked_add(td_rva)?;
    let bytes = driver.read_bytes(td + 0x10, 64)?;
    let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
    Some(String::from_utf8_lossy(&bytes[..end]).into_owned())
}

pub fn resolve_loan_contract_vtable(
    driver: &ProcessHandle,
    module_base: u64,
    table_base: u64,
) -> u64 {
    let cache = LOAN_VTABLE_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((cached_pid, cached_vt)) = *guard {
            if cached_pid == driver.pid && is_valid_ptr(cached_vt) {
                return cached_vt;
            }
        }
    }

    let mut found_vt: Option<u64> = None;
    if let Some(p1) = driver.read_u64(table_base + 0xB8) {
        if let Some(vec_addr) = driver.read_u64(p1 + 0x80) {
            if let (Some(vs), Some(ve)) = (driver.read_u64(vec_addr), driver.read_u64(vec_addr + 8))
            {
                if is_valid_ptr(vs) && ve >= vs && (ve - vs) % 8 == 0 {
                    let count = ((ve - vs) / 8) as usize;
                    let scan_limit = count.min(250_000);
                    let (buf, _valid) = driver.read_bytes_resilient(vs, scan_limit * 8);
                    for chunk in buf.chunks_exact(8) {
                        let person_ptr = u64::from_le_bytes(chunk.try_into().unwrap());
                        if !is_valid_ptr(person_ptr) {
                            continue;
                        }
                        let sub_d0 = match driver.read_u64(person_ptr + 0xD0) {
                            Some(p) if is_valid_ptr(p) => p,
                            _ => continue,
                        };
                        let slot0 = match driver.read_u64(sub_d0) {
                            Some(p) if is_valid_ptr(p) => p,
                            _ => continue,
                        };
                        if let Some(name) = read_rtti_class_name(driver, slot0, module_base) {
                            if name == ".?AVLOAN_CONTRACT@db@@" {
                                if let Some(vt) = driver.read_u64(slot0) {
                                    found_vt = Some(vt);
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let final_vt = found_vt.unwrap_or_else(|| module_base.wrapping_add(LOAN_CONTRACT_VTABLE_FALLBACK_RVA));
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((driver.pid, final_vt));
    }
    final_vt
}

pub fn resolve_full_transfer_offer_vtable(
    driver: &ProcessHandle,
    module_base: u64,
) -> u64 {
    let cache = FULL_TRANSFER_OFFER_VTABLE_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((cached_pid, cached_vt)) = *guard {
            if cached_pid == driver.pid && is_valid_ptr(cached_vt) {
                return cached_vt;
            }
        }
    }

    let mut found_vt: Option<u64> = None;
    if let Some(tm_ptr) = driver.read_u64(module_base + TRANSFER_MANAGER_OFFSET).filter(|&p| is_valid_ptr(p)) {
        if let (Some(vs), Some(ve)) = (driver.read_u64(tm_ptr + 0x020), driver.read_u64(tm_ptr + 0x028)) {
            if is_valid_ptr(vs) && ve >= vs && (ve - vs) % 8 == 0 {
                let count = ((ve - vs) / 8) as usize;
                let scan_limit = count.min(50);
                if let Some(bytes) = driver.read_bytes(vs, scan_limit * 8) {
                    for chunk in bytes.chunks_exact(8) {
                        let offer_ptr = u64::from_le_bytes(chunk.try_into().unwrap());
                        if is_valid_ptr(offer_ptr) {
                            if let Some(name) = read_rtti_class_name(driver, offer_ptr, module_base) {
                                if name == ".?AVFULL_TRANSFER_OFFER@@" {
                                    if let Some(vt) = driver.read_u64(offer_ptr) {
                                        found_vt = Some(vt);
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let final_vt = found_vt.unwrap_or_else(|| module_base.wrapping_add(FULL_TRANSFER_OFFER_VTABLE_FALLBACK_RVA));
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((driver.pid, final_vt));
    }
    final_vt
}

pub fn resolve_loan_offer_vtable(
    driver: &ProcessHandle,
    module_base: u64,
) -> u64 {
    let cache = LOAN_OFFER_VTABLE_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((cached_pid, cached_vt)) = *guard {
            if cached_pid == driver.pid && is_valid_ptr(cached_vt) {
                return cached_vt;
            }
        }
    }

    let mut found_vt: Option<u64> = None;
    if let Some(tm_ptr) = driver.read_u64(module_base + TRANSFER_MANAGER_OFFSET).filter(|&p| is_valid_ptr(p)) {
        if let (Some(vs), Some(ve)) = (driver.read_u64(tm_ptr + 0x038), driver.read_u64(tm_ptr + 0x040)) {
            if is_valid_ptr(vs) && ve >= vs && (ve - vs) % 8 == 0 {
                let count = ((ve - vs) / 8) as usize;
                let scan_limit = count.min(50);
                if let Some(bytes) = driver.read_bytes(vs, scan_limit * 8) {
                    for chunk in bytes.chunks_exact(8) {
                        let offer_ptr = u64::from_le_bytes(chunk.try_into().unwrap());
                        if is_valid_ptr(offer_ptr) {
                            if let Some(name) = read_rtti_class_name(driver, offer_ptr, module_base) {
                                if name == ".?AVLOAN_OFFER@@" {
                                    if let Some(vt) = driver.read_u64(offer_ptr) {
                                        found_vt = Some(vt);
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let final_vt = found_vt.unwrap_or_else(|| module_base.wrapping_add(LOAN_OFFER_VTABLE_FALLBACK_RVA));
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((driver.pid, final_vt));
    }
    final_vt
}

fn register_in_tm_vector(
    driver: &ProcessHandle,
    module_base: u64,
    vec_offset: u64,
    offer_ptr: u64,
) -> Result<Option<InjectedOfferBackup>, String> {
    let tm_ptr = match driver.read_u64(module_base + TRANSFER_MANAGER_OFFSET) {
        Some(p) if is_valid_ptr(p) => p,
        _ => return Ok(None),
    };
    let vs = match driver.read_u64(tm_ptr + vec_offset) {
        Some(p) if is_valid_ptr(p) => p,
        _ => return Ok(None),
    };
    let ve = match driver.read_u64(tm_ptr + vec_offset + 0x08) {
        Some(p) if p >= vs => p,
        _ => return Ok(None),
    };
    let vc = match driver.read_u64(tm_ptr + vec_offset + 0x10) {
        Some(p) if p >= ve => p,
        _ => return Ok(None),
    };

    if vc > ve {
        write_u64_val(driver, ve, offer_ptr)?;
        write_u64_val(driver, tm_ptr + vec_offset + 0x08, ve + 8)?;
        Ok(Some(InjectedOfferBackup {
            vector_offset: vec_offset,
            offer_ptr,
        }))
    } else {
        Ok(None)
    }
}

fn cancel_injected_offer(
    driver: &ProcessHandle,
    module_base: u64,
    backup: &InjectedOfferBackup,
) -> Result<(), String> {
    let tm_ptr = match driver.read_u64(module_base + TRANSFER_MANAGER_OFFSET) {
        Some(p) if is_valid_ptr(p) => p,
        _ => return Ok(()),
    };
    let vs = match driver.read_u64(tm_ptr + backup.vector_offset) {
        Some(p) if is_valid_ptr(p) => p,
        _ => return Ok(()),
    };
    let ve = match driver.read_u64(tm_ptr + backup.vector_offset + 0x08) {
        Some(p) if p >= vs && (p - vs) >= 8 => p,
        _ => return Ok(()),
    };

    let count = ((ve - vs) / 8) as usize;
    if count == 0 {
        return Ok(());
    }

    if let Some(bytes) = driver.read_bytes(vs, count * 8) {
        let mut entries: Vec<u64> = bytes
            .chunks_exact(8)
            .map(|c| u64::from_le_bytes(c.try_into().unwrap()))
            .collect();
        if let Some(pos) = entries.iter().rposition(|&p| p == backup.offer_ptr) {
            entries.remove(pos);
            let new_bytes: Vec<u8> = entries.iter().flat_map(|e| e.to_le_bytes()).collect();
            driver.write_bytes_protected(vs, &new_bytes)?;
            write_u64_val(driver, tm_ptr + backup.vector_offset + 0x08, vs + (entries.len() as u64) * 8)?;
        }
    }
    Ok(())
}

fn reset_pd_stats_master(
    driver: &ProcessHandle,
    pd_base: u64,
) -> Result<Option<StatsMasterBackup>, String> {
    let stats_ptr = match driver.read_u64(pd_base + 0x110) {
        Some(p) if is_valid_ptr(p) => p,
        _ => return Ok(None),
    };

    let orig_bytes = match driver.read_bytes(stats_ptr, STATS_MASTER_BUFFER_SIZE) {
        Some(b) => b,
        None => return Ok(None),
    };

    let zero_buf = vec![0u8; STATS_MASTER_BUFFER_SIZE];
    driver.write_bytes_protected(stats_ptr, &zero_buf)?;

    Ok(Some(StatsMasterBackup {
        stats_ptr,
        orig_bytes,
    }))
}

fn read_squad_vec(driver: &ProcessHandle, team_ptr: u64) -> Result<(u64, u64, u64, Vec<u64>), String> {
    let vs = driver
        .read_u64(team_ptr + 0x038)
        .ok_or_else(|| "Failed to read TEAM+0x038 start".to_string())?;
    let ve = driver
        .read_u64(team_ptr + 0x040)
        .ok_or_else(|| "Failed to read TEAM+0x040 end".to_string())?;
    let vc = driver
        .read_u64(team_ptr + 0x048)
        .ok_or_else(|| "Failed to read TEAM+0x048 cap".to_string())?;

    if vs == 0 && ve == 0 {
        return Ok((0, 0, 0, Vec::new()));
    }
    if !is_valid_ptr(vs) || ve < vs || vc < ve || (ve - vs) % 8 != 0 {
        return Err("Invalid TEAM+0x038 squad vector bounds".to_string());
    }
    let count = ((ve - vs) / 8) as usize;
    if count > MAX_SQUAD_SLOTS {
        return Err(format!("Squad vector exceeds {} slots ({})", MAX_SQUAD_SLOTS, count));
    }
    let mut entries = Vec::with_capacity(count);
    if count > 0 {
        let bytes = driver
            .read_bytes(vs, count * 8)
            .ok_or_else(|| "Failed to read squad vector entries".to_string())?;
        for chunk in bytes.chunks_exact(8) {
            entries.push(u64::from_le_bytes(chunk.try_into().unwrap()));
        }
    }
    Ok((vs, ve, vc, entries))
}

fn write_u64_val(driver: &ProcessHandle, addr: u64, val: u64) -> Result<(), String> {
    driver.write_bytes_protected(addr, &val.to_le_bytes()).map(|_| ())
}

fn write_i32_val(driver: &ProcessHandle, addr: u64, val: i32) -> Result<(), String> {
    driver.write_bytes_protected(addr, &val.to_le_bytes()).map(|_| ())
}

fn remove_pd_from_team_squad(
    driver: &ProcessHandle,
    team_ptr: u64,
    pd_base: u64,
    backups: &mut Vec<SquadVecBackup>,
) -> Result<(), String> {
    if !is_valid_ptr(team_ptr) {
        return Ok(());
    }
    let (vs, ve, vc, entries) = read_squad_vec(driver, team_ptr)?;
    let (filtered, removed) = compute_squad_vec_remove(&entries, pd_base);
    if !removed {
        return Ok(());
    }
    let orig_bytes = entries
        .iter()
        .flat_map(|e| e.to_le_bytes())
        .collect::<Vec<u8>>();
    backups.push(SquadVecBackup {
        team_ptr,
        orig_start: vs,
        orig_end: ve,
        orig_cap: vc,
        orig_bytes,
    });
    let new_bytes: Vec<u8> = filtered.iter().flat_map(|e| e.to_le_bytes()).collect();
    if !new_bytes.is_empty() {
        driver.write_bytes_protected(vs, &new_bytes)?;
    }
    let new_end = vs + (filtered.len() as u64) * 8;
    write_u64_val(driver, team_ptr + 0x040, new_end)?;
    Ok(())
}

fn add_pd_to_team_squad(
    driver: &ProcessHandle,
    team_ptr: u64,
    pd_base: u64,
    backups: &mut Vec<SquadVecBackup>,
) -> Result<(), String> {
    let (vs, ve, vc, entries) = read_squad_vec(driver, team_ptr)?;
    if entries.contains(&pd_base) {
        return Ok(());
    }
    let cap_slots = if vc >= vs && vc > 0 {
        ((vc - vs) / 8) as usize
    } else {
        0
    };
    let (new_entries, needs_realloc) = compute_squad_vec_add(&entries, cap_slots, pd_base);
    if new_entries.len() > MAX_SQUAD_SLOTS {
        return Err(format!(
            "Destination squad exceeds 4096-byte page limit ({} slots)",
            MAX_SQUAD_SLOTS
        ));
    }

    let orig_bytes = entries
        .iter()
        .flat_map(|e| e.to_le_bytes())
        .collect::<Vec<u8>>();
    backups.push(SquadVecBackup {
        team_ptr,
        orig_start: vs,
        orig_end: ve,
        orig_cap: vc,
        orig_bytes,
    });

    if !needs_realloc && is_valid_ptr(vs) {
        write_u64_val(driver, ve, pd_base)?;
        write_u64_val(driver, team_ptr + 0x040, ve + 8)?;
    } else {
        let new_start = driver.alloc_rw_page(0x1000)?;
        let new_bytes: Vec<u8> = new_entries.iter().flat_map(|e| e.to_le_bytes()).collect();
        driver.write_bytes_protected(new_start, &new_bytes)?;
        let new_end = new_start + (new_entries.len() as u64) * 8;
        let new_cap = new_start + 0x1000;
        write_u64_val(driver, team_ptr + 0x038, new_start)?;
        write_u64_val(driver, team_ptr + 0x040, new_end)?;
        write_u64_val(driver, team_ptr + 0x048, new_cap)?;
    }
    Ok(())
}

pub fn read_live_transfer_state(
    driver: &ProcessHandle,
    table_base: u64,
    uid: u32,
    hint_person_addr: Option<u64>,
) -> Result<LiveTransferState, String> {
    let ptrs = resolve_live_player_ptrs(driver, table_base, uid, hint_person_addr)?;
    let person_buf = driver
        .read_bytes(ptrs.person_ptr, 0x16C)
        .ok_or_else(|| "Failed to read PersonBase".to_string())?;
    let player_buf = driver
        .read_bytes(ptrs.player_data_base, 0x458)
        .ok_or_else(|| "Failed to read PlayerDataBase".to_string())?;

    let direct_ptr = u64::from_le_bytes(person_buf[0x48..0x50].try_into().unwrap());
    let f_entry = u64::from_le_bytes(person_buf[0x58..0x60].try_into().unwrap());
    let l_entry = u64::from_le_bytes(person_buf[0x60..0x68].try_into().unwrap());
    let c_entry = u64::from_le_bytes(person_buf[0x68..0x70].try_into().unwrap());
    let first = if is_valid_ptr(f_entry) {
        driver
            .read_u64(f_entry)
            .filter(|&p| is_valid_ptr(p))
            .map(|p| driver.read_fm_string(p))
            .unwrap_or_default()
    } else {
        String::new()
    };
    let last = if is_valid_ptr(l_entry) {
        driver
            .read_u64(l_entry)
            .filter(|&p| is_valid_ptr(p))
            .map(|p| driver.read_fm_string(p))
            .unwrap_or_default()
    } else {
        String::new()
    };
    let common = if is_valid_ptr(c_entry) {
        driver
            .read_u64(c_entry)
            .filter(|&p| is_valid_ptr(p))
            .map(|p| driver.read_fm_string(p))
            .unwrap_or_default()
    } else {
        String::new()
    };
    let combined = format!("{} {}", first, last).trim().to_string();
    let full_name = if !common.trim().is_empty() {
        common.trim().to_string()
    } else if !combined.is_empty() {
        combined
    } else if is_valid_ptr(direct_ptr) {
        let d = driver.read_fm_string(direct_ptr);
        if !d.trim().is_empty() {
            d.trim().to_string()
        } else {
            format!("Player {}", uid)
        }
    } else {
        format!("Player {}", uid)
    };

    let mut best_pos = "N/A".to_string();
    let mut best_rating = 0u8;
    for (idx, pos_name) in POSITIONS_NAMES.iter().enumerate() {
        let rating = player_buf[ptrs.playing_data_offset + idx];
        if rating > best_rating {
            best_rating = rating;
            best_pos = (*pos_name).to_string();
        }
    }
    let is_goalkeeper = player_buf[ptrs.playing_data_offset] >= 15;

    let contract_ptr = u64::from_le_bytes(person_buf[0xC8..0xD0].try_into().unwrap());
    let (current_team_ptr, current_club_ptr, current_club_id, current_club_name, current_wage_per_week, contract_expiry) =
        if is_valid_ptr(contract_ptr) {
            let team_ptr = driver.read_u64(contract_ptr + 0x10).unwrap_or(0);
            let (club_ptr, club_name) = read_team_club_info(driver, team_ptr);
            let club_id = if is_valid_ptr(club_ptr) {
                (club_ptr & 0xFFFFFF) as u32
            } else {
                0
            };
            let wage = driver.read_i32(contract_ptr + 0x18).unwrap_or(0).max(0) as u32;
            let exp_day = driver.read_u16(contract_ptr + 0x40).unwrap_or(0) & 0x01FF;
            let exp_yr = driver.read_u16(contract_ptr + 0x42).unwrap_or(0);
            let exp_str = if (1..=366).contains(&exp_day) && (2000..=2100).contains(&exp_yr) {
                Some(format_fm_date_english(exp_day, exp_yr).0)
            } else {
                None
            };
            (team_ptr, club_ptr, club_id, club_name, wage, exp_str)
        } else {
            (0, 0, 0, "Free Agent".to_string(), 0, None)
        };

    let sub_d0 = u64::from_le_bytes(person_buf[0xD0..0xD8].try_into().unwrap());
    let loan_ptr = if is_valid_ptr(sub_d0) {
        driver.read_u64(sub_d0).filter(|&p| is_valid_ptr(p))
    } else {
        None
    };

    let (
        is_on_loan,
        loan_club_ptr,
        loan_club_name,
        loan_end_date,
        loan_playing_monthly_fee,
        loan_unused_monthly_fee,
        loan_agreed_playing_time,
    ) = if let Some(lp) = loan_ptr {
        let l_team = driver.read_u64(lp + 0x10).unwrap_or(0);
        let (l_club, l_name) = read_team_club_info(driver, l_team);
        let end_day = driver.read_u16(lp + 0x40).unwrap_or(0) & 0x01FF;
        let end_yr = driver.read_u16(lp + 0x42).unwrap_or(0);
        let end_str = if (1..=366).contains(&end_day) && (2000..=2100).contains(&end_yr) {
            Some(format_fm_date_english(end_day, end_yr).0)
        } else {
            None
        };
        let p_fee = driver.read_i32(lp + 0xB4);
        let u_fee = driver.read_i32(lp + 0xB8);
        let pt_byte = driver.read_bytes(lp + 0x4C, 1).map(|b| b[0]);
        (
            true,
            if is_valid_ptr(l_club) { Some(l_club) } else { None },
            Some(l_name),
            end_str,
            p_fee,
            u_fee,
            pt_byte,
        )
    } else {
        (false, None, None, None, None, None, None)
    };

    let live_date = resolve_live_date(driver, Some(table_base));
    let (in_game_date, in_game_iso_date, loan_end_options) = match live_date {
        Some((day, yr)) => {
            let info = calculate_season(day, yr);
            let opts = compute_loan_end_options(day, yr);
            (info.display_date, Some(info.iso_date), opts)
        }
        None => ("dataUndefine".to_string(), None, Vec::new()),
    };

    Ok(LiveTransferState {
        uid,
        person_address: ptrs.person_ptr,
        player_data_base: ptrs.player_data_base,
        full_name,
        primary_position: best_pos,
        is_goalkeeper,
        current_club_ptr,
        current_club_id,
        current_club_name,
        current_team_ptr,
        current_wage_per_week,
        contract_expiry,
        is_on_loan,
        loan_club_ptr,
        loan_club_name,
        loan_end_date,
        loan_playing_monthly_fee,
        loan_unused_monthly_fee,
        loan_agreed_playing_time,
        in_game_date,
        in_game_iso_date,
        loan_end_options,
        playing_time_options: playing_time_options_for_player(is_goalkeeper),
        has_transfer_undo: has_transfer_undo(uid),
    })
}

fn find_ntc_for_nation(driver: &ProcessHandle, ntc_vt: u64, target_nation: u64, nation_uid: u32) -> Option<u64> {
    let vt_bytes = ntc_vt.to_le_bytes();
    let mut addr = 0x1000_0000u64;
    while addr < 0x7FFF_FFFF_FFFFu64 {
        let Some((base_addr, region_size, state, protect)) = driver.query_memory_region(addr) else {
            break;
        };
        let is_rw = state == 0x1000
            && (protect & 0xCC) != 0
            && (protect & super::driver::PAGE_GUARD) == 0
            && (protect & super::driver::PAGE_NOACCESS) == 0
            && region_size > 0;
        if is_rw {
            let mut off = 0usize;
            while off < region_size {
                let chunk_sz = (region_size - off).min(0x40_0000);
                if let Some(buf) = driver.read_bytes(base_addr + off as u64, chunk_sz) {
                    for pos in (0..buf.len().saturating_sub(7)).step_by(8) {
                        if buf[pos..pos + 8] == vt_bytes {
                            let inst = base_addr + off as u64 + pos as u64;
                            if driver.read_u64(inst + NTC_NATION_PTR_OFF).unwrap_or(0) == target_nation
                                && driver.read_u32(inst + NTC_NATION_UID_OFF).unwrap_or(0) == nation_uid
                            {
                                if let (Some(vs), Some(ve), Some(vc)) = (
                                    driver.read_u64(inst + NTC_PAST_TRANSFER_VEC_OFF),
                                    driver.read_u64(inst + NTC_PAST_TRANSFER_VEC_OFF + 8),
                                    driver.read_u64(inst + NTC_PAST_TRANSFER_VEC_OFF + 16),
                                ) {
                                    let vec_ok = (vs == 0 && ve == 0 && vc == 0)
                                        || (is_valid_ptr(vs) && ve >= vs && vc >= ve && (ve - vs) % 8 == 0 && (vc - vs) <= 0x10000);
                                    if vec_ok {
                                        return Some(inst);
                                    }
                                }
                            }
                        }
                    }
                }
                off += chunk_sz;
            }
        }
        addr = base_addr.saturating_add((region_size as u64).max(0x1000));
    }
    None
}

fn verify_uid_before_write(driver: &ProcessHandle, person_ptr: u64, expected_uid: u32) -> Result<(), String> {
    let live_uid = driver
        .read_u32(person_ptr + 0x0C)
        .ok_or_else(|| "Failed to verify PersonBase+0x0C UID".to_string())?;
    if live_uid != expected_uid {
        return Err(format!(
            "UID mismatch before write: expected {}, got {}",
            expected_uid, live_uid
        ));
    }
    Ok(())
}

pub fn execute_permanent_transfer(
    driver: &ProcessHandle,
    module_base: u64,
    table_base: u64,
    payload: PermanentTransferPayload,
) -> Result<(TransferActionResult, Option<PlayerRecord>), String> {
    let ptrs = resolve_live_player_ptrs(driver, table_base, payload.uid, payload.hint_person_address)?;
    verify_uid_before_write(driver, ptrs.person_ptr, payload.uid)?;

    let contract_ptr = driver
        .read_u64(ptrs.person_ptr + 0xC8)
        .filter(|&p| is_valid_ptr(p))
        .ok_or_else(|| "Player has no active club contract".to_string())?;
    let parent_team = driver.read_u64(contract_ptr + 0x10).unwrap_or(0);
    let (src_club_ptr, _) = read_team_club_info(driver, parent_team);

    let sub_d0 = driver.read_u64(ptrs.person_ptr + 0xD0).unwrap_or(0);
    let is_on_loan = is_valid_ptr(sub_d0) && driver.read_u64(sub_d0).map(is_valid_ptr).unwrap_or(false);

    validate_permanent_transfer_input(
        src_club_ptr,
        payload.destination_club_ptr,
        is_on_loan,
        payload.transfer_fee,
    )?;

    let dest_team = resolve_club_first_team(driver, payload.destination_club_ptr)?;

    let orig_pd130 = driver.read_u64(ptrs.player_data_base + 0x130).unwrap_or(0);
    let orig_pd138 = driver.read_u64(ptrs.player_data_base + 0x138).unwrap_or(0);
    let orig_pd140 = driver.read_u64(ptrs.player_data_base + 0x140).unwrap_or(0);
    let orig_sub_d0_slot0 = if is_valid_ptr(sub_d0) {
        driver.read_u64(sub_d0)
    } else {
        None
    };

    let mut squad_backups = Vec::new();
    let mut finance_backups = Vec::new();

    remove_pd_from_team_squad(driver, parent_team, ptrs.player_data_base, &mut squad_backups)?;
    if is_valid_ptr(orig_pd130) && orig_pd130 != parent_team {
        remove_pd_from_team_squad(driver, orig_pd130, ptrs.player_data_base, &mut squad_backups)?;
    }
    add_pd_to_team_squad(driver, dest_team, ptrs.player_data_base, &mut squad_backups)?;

    write_u64_val(driver, contract_ptr + 0x10, dest_team)?;
    write_u64_val(driver, ptrs.player_data_base + 0x130, dest_team)?;
    write_u64_val(driver, ptrs.player_data_base + 0x138, dest_team)?;
    if orig_pd140 != 0 {
        write_u64_val(driver, ptrs.player_data_base + 0x140, dest_team)?;
    }

    if payload.transfer_fee > 0 {
        let buyer_fin = driver.read_u64(payload.destination_club_ptr + 0x150).unwrap_or(0);
        let seller_fin = driver.read_u64(src_club_ptr + 0x150).unwrap_or(0);
        if is_valid_ptr(buyer_fin) && is_valid_ptr(seller_fin) {
            let buyer_bank = driver.read_i32(buyer_fin + 0x14).unwrap_or(0);
            let seller_bank = driver.read_i32(seller_fin + 0x14).unwrap_or(0);
            let buyer_full = is_full_club_finance(driver, buyer_fin);
            let seller_full = is_full_club_finance(driver, seller_fin);
            let buyer_tb = if buyer_full { driver.read_i32(buyer_fin + 0x7CC) } else { None };
            let seller_tb = if seller_full {
                Some((
                    driver.read_i32(seller_fin + 0x7CC).unwrap_or(0),
                    driver.read_i32(seller_fin + 0x7D8).unwrap_or(100),
                ))
            } else {
                None
            };

            let (new_bb, new_sb, new_btb, new_stb) = compute_finance_settlement(
                buyer_bank,
                seller_bank,
                buyer_tb,
                seller_tb,
                payload.transfer_fee,
            );

            let b_mb = if buyer_full { driver.read_i32(buyer_fin + CLUB_FIN_MONTH_BOUGHT_OFF) } else { None };
            let b_sb = if buyer_full { driver.read_i32(buyer_fin + CLUB_FIN_SEASON_BOUGHT_OFF) } else { None };
            let s_ms = if seller_full { driver.read_i32(seller_fin + CLUB_FIN_MONTH_SOLD_OFF) } else { None };
            let s_ss = if seller_full { driver.read_i32(seller_fin + CLUB_FIN_SEASON_SOLD_OFF) } else { None };

            finance_backups.push(FinanceBackup {
                fin_ptr: buyer_fin,
                orig_bank: buyer_bank,
                orig_tb: buyer_tb,
                orig_month_bought: b_mb,
                orig_season_bought: b_sb,
                orig_month_sold: None,
                orig_season_sold: None,
            });
            finance_backups.push(FinanceBackup {
                fin_ptr: seller_fin,
                orig_bank: seller_bank,
                orig_tb: seller_tb.map(|(tb, _)| tb),
                orig_month_bought: None,
                orig_season_bought: None,
                orig_month_sold: s_ms,
                orig_season_sold: s_ss,
            });

            write_i32_val(driver, buyer_fin + 0x14, new_bb)?;
            write_i32_val(driver, seller_fin + 0x14, new_sb)?;
            if let Some(btb) = new_btb {
                write_i32_val(driver, buyer_fin + 0x7CC, btb)?;
            }
            if let Some(stb) = new_stb {
                write_i32_val(driver, seller_fin + 0x7CC, stb)?;
            }
            if let (Some(mb), Some(sb)) = (b_mb, b_sb) {
                let (nmb, nsb) = compute_finance_ledger_delta(mb, sb, payload.transfer_fee);
                write_i32_val(driver, buyer_fin + CLUB_FIN_MONTH_BOUGHT_OFF, nmb)?;
                write_i32_val(driver, buyer_fin + CLUB_FIN_SEASON_BOUGHT_OFF, nsb)?;
            }
            if let (Some(ms), Some(ss)) = (s_ms, s_ss) {
                let (nms, nss) = compute_finance_ledger_delta(ms, ss, payload.transfer_fee);
                write_i32_val(driver, seller_fin + CLUB_FIN_MONTH_SOLD_OFF, nms)?;
                write_i32_val(driver, seller_fin + CLUB_FIN_SEASON_SOLD_OFF, nss)?;
            }
        }
    }

    // In-game transaction registration: FULL_TRANSFER_OFFER at TM+0x020
    let (cur_day, cur_yr) = resolve_live_date(driver, Some(table_base)).unwrap_or((1, 2024));
    let fto_vtable = resolve_full_transfer_offer_vtable(driver, module_base);
    let fto_bytes = build_full_transfer_offer_bytes(
        fto_vtable,
        ptrs.person_ptr,
        dest_team,
        parent_team,
        payload.transfer_fee,
        cur_day,
        cur_yr,
    );
    let offer_page = driver.alloc_rw_page(0x1000)?;
    driver.write_bytes_protected(offer_page, &fto_bytes)?;
    let injected_offer = register_in_tm_vector(driver, module_base, 0x020, offer_page)?;

    // Season stats separation: zero active PD+0x110 stats buffer on mid-season move
    let stats_backup = reset_pd_stats_master(driver, ptrs.player_data_base)?;

    // Domain 3: Person+0x138 (PreviousClub*) & FULL_CONTRACT +0x3C/+0x44 DateStructs (NEVER touch PD+0x1D8!)
    let mut orig_prev_club_ptr = None;
    if is_valid_ptr(src_club_ptr) && src_club_ptr != payload.destination_club_ptr {
        if let Some(prev_c) = driver.read_u64(ptrs.person_ptr + PERSON_PREV_CLUB_OFF) {
            orig_prev_club_ptr = Some((ptrs.person_ptr, prev_c));
            let _ = write_u64_val(driver, ptrs.person_ptr + PERSON_PREV_CLUB_OFF, src_club_ptr);
        }
    }
    let live_date_opt = resolve_live_date(driver, Some(table_base));
    let mut orig_contract_start_date = None;
    let mut orig_contract_joined_date = None;
    if let Some((ld_day, ld_yr)) = live_date_opt {
        let mut live_date_bytes = [0u8; 4];
        live_date_bytes[0..2].copy_from_slice(&ld_day.to_le_bytes());
        live_date_bytes[2..4].copy_from_slice(&ld_yr.to_le_bytes());
        if let Some(b_start) = driver.read_bytes(contract_ptr + CONTRACT_START_DATE_OFF, 4) {
            if let Ok(arr) = <[u8; 4]>::try_from(b_start.as_slice()) {
                orig_contract_start_date = Some((contract_ptr, arr));
                let _ = driver.write_bytes_protected(contract_ptr + CONTRACT_START_DATE_OFF, &live_date_bytes);
            }
        }
        if let Some(b_joined) = driver.read_bytes(contract_ptr + CONTRACT_JOINED_DATE_OFF, 4) {
            if let Ok(arr) = <[u8; 4]>::try_from(b_joined.as_slice()) {
                orig_contract_joined_date = Some((contract_ptr, arr));
                let _ = driver.write_bytes_protected(contract_ptr + CONTRACT_JOINED_DATE_OFF, &live_date_bytes);
            }
        }
    }

    // Domain 2: PAST_TRANSFER (0xB0) into NATIONAL_TEAM_CONTAINER + 0x138 (buyer & seller if cross-border)
    let mut past_transfer_backups = Vec::new();
    let p_nation = driver.read_u64(ptrs.person_ptr + 0x70).unwrap_or(0);
    let src_senior_team = resolve_club_first_team(driver, src_club_ptr).unwrap_or(parent_team);
    let dest_comp = driver.read_u64(dest_team + 0x50).unwrap_or(0);
    let src_comp = driver.read_u64(src_senior_team + 0x50).unwrap_or(0);
    let (b_day, b_yr) = driver
        .read_bytes(ptrs.person_ptr + 0x44, 4)
        .map(|b| (u16::from_le_bytes([b[0], b[1]]), u16::from_le_bytes([b[2], b[3]])))
        .unwrap_or((0, 0));
    let age_u8 = compute_player_age_u8(b_day, b_yr, cur_day, cur_yr);
    let ptx_bytes = build_past_transfer_bytes(
        ptrs.person_ptr, p_nation, dest_team, src_senior_team, dest_comp, src_comp,
        cur_day, cur_yr, payload.transfer_fee, age_u8,
    );
    if let Ok(ptx_page) = driver.alloc_rw_page(0x1000) {
        if driver.write_bytes_protected(ptx_page, &ptx_bytes).is_ok() {
            let buyer_nation = driver.read_u64(payload.destination_club_ptr + 0xD8).unwrap_or(0);
            let seller_nation = if is_valid_ptr(src_club_ptr) { driver.read_u64(src_club_ptr + 0xD8).unwrap_or(0) } else { 0 };
            let mut nations = Vec::new();
            if is_valid_ptr(buyer_nation) { nations.push(buyer_nation); }
            if is_valid_ptr(seller_nation) && seller_nation != buyer_nation { nations.push(seller_nation); }
            let ntc_vt = module_base + NTC_VTABLE_FALLBACK_RVA;
            for nat in nations {
                let nat_uid = driver.read_u32(nat + 0x0C).unwrap_or(0);
                if let Some(ntc_inst) = find_ntc_for_nation(driver, ntc_vt, nat, nat_uid) {
                    let vec_addr = ntc_inst + NTC_PAST_TRANSFER_VEC_OFF;
                    if let (Some(vs), Some(ve), Some(vc)) = (driver.read_u64(vec_addr), driver.read_u64(vec_addr + 8), driver.read_u64(vec_addr + 16)) {
                        if ve < vc {
                            if write_u64_val(driver, ve, ptx_page).is_ok() && write_u64_val(driver, vec_addr + 8, ve + 8).is_ok() {
                                past_transfer_backups.push(PastTransferBackup { vec_addr, orig_vs: vs, orig_ve: ve, orig_vc: vc, reallocated: false });
                            }
                        } else if ve >= vs && (ve - vs) % 8 == 0 {
                            let cnt = ((ve - vs) / 8) as usize;
                            let new_cap = (cnt + 16) * 8;
                            if let Ok(new_buf) = driver.alloc_rw_page(new_cap) {
                                let copied = if cnt == 0 {
                                    true
                                } else {
                                    driver.read_bytes(vs, cnt * 8).map(|old| driver.write_bytes_protected(new_buf, &old).is_ok()).unwrap_or(false)
                                };
                                if copied && write_u64_val(driver, new_buf + (cnt * 8) as u64, ptx_page).is_ok() {
                                    let mut hdr = [0u8; 24];
                                    hdr[0..8].copy_from_slice(&new_buf.to_le_bytes());
                                    hdr[8..16].copy_from_slice(&(new_buf + ((cnt + 1) * 8) as u64).to_le_bytes());
                                    hdr[16..24].copy_from_slice(&(new_buf + new_cap as u64).to_le_bytes());
                                    if driver.write_bytes_protected(vec_addr, &hdr).is_ok() {
                                        past_transfer_backups.push(PastTransferBackup { vec_addr, orig_vs: vs, orig_ve: ve, orig_vc: vc, reallocated: true });
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    {
        let mut map = undo_stack().lock().unwrap_or_else(|e| e.into_inner());
        map.insert(
            payload.uid,
            TransferUndoSnapshot {
                uid: payload.uid,
                person_ptr: ptrs.person_ptr,
                pd_base: ptrs.player_data_base,
                contract_ptr: Some(contract_ptr),
                orig_contract_team: Some(parent_team),
                orig_pd130,
                orig_pd138,
                orig_pd140,
                orig_sub_d0_ptr: sub_d0,
                orig_sub_d0_slot0,
                squad_backups,
                finance_backups,
                injected_offer,
                stats_backup,
                orig_prev_club_ptr,
                orig_contract_start_date,
                orig_contract_joined_date,
                past_transfer_backups,
            },
        );
    }

    let state = read_live_transfer_state(driver, table_base, payload.uid, Some(ptrs.person_ptr))?;
    let (d, y) = resolve_live_date(driver, Some(table_base)).unwrap_or((1, 2024));
    let updated_record = extract_single_player(driver, ptrs.person_ptr, d, y);
    Ok((
        TransferActionResult {
            success: true,
            action: "permanent_transfer".to_string(),
            message: format!("Transferred {} to {}", state.full_name, state.current_club_name),
            state: Some(state),
        },
        updated_record,
    ))
}

pub fn execute_loan_transfer(
    driver: &ProcessHandle,
    module_base: u64,
    table_base: u64,
    payload: LoanTransferPayload,
) -> Result<(TransferActionResult, Option<PlayerRecord>), String> {
    let ptrs = resolve_live_player_ptrs(driver, table_base, payload.uid, payload.hint_person_address)?;
    verify_uid_before_write(driver, ptrs.person_ptr, payload.uid)?;

    let contract_ptr = driver
        .read_u64(ptrs.person_ptr + 0xC8)
        .filter(|&p| is_valid_ptr(p))
        .ok_or_else(|| "Player has no active parent club contract".to_string())?;
    let parent_team = driver.read_u64(contract_ptr + 0x10).unwrap_or(0);
    let (parent_club_ptr, _) = read_team_club_info(driver, parent_team);
    let actual_wage = driver.read_i32(contract_ptr + 0x18).unwrap_or(0).max(0);

    let player_buf = driver
        .read_bytes(ptrs.player_data_base, 0x458)
        .ok_or_else(|| "Failed to read PlayerDataBase".to_string())?;
    let is_goalkeeper = player_buf[ptrs.playing_data_offset] >= 15;

    let sub_d0 = driver.read_u64(ptrs.person_ptr + 0xD0).unwrap_or(0);
    let is_on_loan = is_valid_ptr(sub_d0) && driver.read_u64(sub_d0).map(is_valid_ptr).unwrap_or(false);

    let live_date = resolve_live_date(driver, Some(table_base));
    let chosen_end = validate_loan_transfer_input(
        parent_club_ptr,
        payload.destination_club_ptr,
        is_on_loan,
        payload.playing_monthly_fee,
        payload.unused_monthly_fee,
        payload.agreed_playing_time,
        is_goalkeeper,
        &payload.loan_end_option,
        live_date,
    )?;
    let (start_day, start_yr) = live_date.unwrap();

    let dest_team = resolve_club_first_team(driver, payload.destination_club_ptr)?;
    let vtable = resolve_loan_contract_vtable(driver, module_base, table_base);
    let lc_bytes = build_loan_contract_bytes(
        vtable,
        ptrs.person_ptr,
        dest_team,
        actual_wage,
        payload.playing_monthly_fee,
        payload.unused_monthly_fee,
        payload.agreed_playing_time,
        start_day,
        start_yr,
        chosen_end.day_of_year,
        chosen_end.year,
    );

    let lc_addr = driver.alloc_rw_page(0x1000)?;
    driver.write_bytes_protected(lc_addr, &lc_bytes)?;

    let orig_pd130 = driver.read_u64(ptrs.player_data_base + 0x130).unwrap_or(0);
    let orig_pd138 = driver.read_u64(ptrs.player_data_base + 0x138).unwrap_or(0);
    let orig_pd140 = driver.read_u64(ptrs.player_data_base + 0x140).unwrap_or(0);
    let orig_sub_d0_slot0 = if is_valid_ptr(sub_d0) {
        driver.read_u64(sub_d0)
    } else {
        None
    };

    if is_valid_ptr(sub_d0) {
        write_u64_val(driver, sub_d0, lc_addr)?;
    } else {
        let new_sub_d0 = driver.alloc_rw_page(0x1000)?;
        write_u64_val(driver, new_sub_d0, lc_addr)?;
        write_u64_val(driver, ptrs.person_ptr + 0xD0, new_sub_d0)?;
    }

    let mut squad_backups = Vec::new();
    add_pd_to_team_squad(driver, dest_team, ptrs.player_data_base, &mut squad_backups)?;

    write_u64_val(driver, ptrs.player_data_base + 0x130, dest_team)?;
    write_u64_val(driver, ptrs.player_data_base + 0x138, dest_team)?;
    if orig_pd140 != 0 {
        write_u64_val(driver, ptrs.player_data_base + 0x140, dest_team)?;
    }

    // In-game transaction registration: LOAN_OFFER at TM+0x038
    let lo_vtable = resolve_loan_offer_vtable(driver, module_base);
    let lo_bytes = build_loan_offer_bytes(
        lo_vtable,
        ptrs.person_ptr,
        dest_team,
        parent_team,
        start_day,
        start_yr,
    );
    let offer_page = driver.alloc_rw_page(0x1000)?;
    driver.write_bytes_protected(offer_page, &lo_bytes)?;
    let injected_offer = register_in_tm_vector(driver, module_base, 0x038, offer_page)?;

    // Season stats separation: zero active PD+0x110 stats buffer on mid-season move
    let stats_backup = reset_pd_stats_master(driver, ptrs.player_data_base)?;

    {
        let mut map = undo_stack().lock().unwrap_or_else(|e| e.into_inner());
        map.insert(
            payload.uid,
            TransferUndoSnapshot {
                uid: payload.uid,
                person_ptr: ptrs.person_ptr,
                pd_base: ptrs.player_data_base,
                contract_ptr: None,
                orig_contract_team: None,
                orig_pd130,
                orig_pd138,
                orig_pd140,
                orig_sub_d0_ptr: sub_d0,
                orig_sub_d0_slot0,
                squad_backups,
                finance_backups: Vec::new(),
                injected_offer,
                stats_backup,
                orig_prev_club_ptr: None,
                orig_contract_start_date: None,
                orig_contract_joined_date: None,
                past_transfer_backups: Vec::new(),
            },
        );
    }

    let state = read_live_transfer_state(driver, table_base, payload.uid, Some(ptrs.person_ptr))?;
    let (d, y) = resolve_live_date(driver, Some(table_base)).unwrap_or((1, 2024));
    let updated_record = extract_single_player(driver, ptrs.person_ptr, d, y);
    Ok((
        TransferActionResult {
            success: true,
            action: "loan_transfer".to_string(),
            message: format!(
                "Loaned {} to {} until {}",
                state.full_name,
                state.loan_club_name.as_deref().unwrap_or("destination"),
                chosen_end.iso_date
            ),
            state: Some(state),
        },
        updated_record,
    ))
}

pub fn execute_terminate_loan(
    driver: &ProcessHandle,
    table_base: u64,
    uid: u32,
    hint_person_addr: Option<u64>,
) -> Result<(TransferActionResult, Option<PlayerRecord>), String> {
    let ptrs = resolve_live_player_ptrs(driver, table_base, uid, hint_person_addr)?;
    verify_uid_before_write(driver, ptrs.person_ptr, uid)?;

    let sub_d0 = driver
        .read_u64(ptrs.person_ptr + 0xD0)
        .filter(|&p| is_valid_ptr(p))
        .ok_or_else(|| "Player is not currently on loan".to_string())?;
    let slot0 = driver
        .read_u64(sub_d0)
        .filter(|&p| is_valid_ptr(p))
        .ok_or_else(|| "Player is not currently on loan".to_string())?;

    let loan_team = driver.read_u64(slot0 + 0x10).unwrap_or(0);
    let contract_ptr = driver
        .read_u64(ptrs.person_ptr + 0xC8)
        .filter(|&p| is_valid_ptr(p))
        .ok_or_else(|| "Player has no active parent club contract".to_string())?;
    let parent_team = driver.read_u64(contract_ptr + 0x10).unwrap_or(0);

    let orig_pd130 = driver.read_u64(ptrs.player_data_base + 0x130).unwrap_or(0);
    let orig_pd138 = driver.read_u64(ptrs.player_data_base + 0x138).unwrap_or(0);
    let orig_pd140 = driver.read_u64(ptrs.player_data_base + 0x140).unwrap_or(0);

    let mut squad_backups = Vec::new();
    if is_valid_ptr(loan_team) && loan_team != parent_team {
        remove_pd_from_team_squad(driver, loan_team, ptrs.player_data_base, &mut squad_backups)?;
    }

    if is_valid_ptr(parent_team) {
        write_u64_val(driver, ptrs.player_data_base + 0x130, parent_team)?;
        write_u64_val(driver, ptrs.player_data_base + 0x138, parent_team)?;
        if orig_pd140 != 0 {
            write_u64_val(driver, ptrs.player_data_base + 0x140, parent_team)?;
        }
    }
    write_u64_val(driver, sub_d0, 0)?;

    {
        let mut map = undo_stack().lock().unwrap_or_else(|e| e.into_inner());
        map.insert(
            uid,
            TransferUndoSnapshot {
                uid,
                person_ptr: ptrs.person_ptr,
                pd_base: ptrs.player_data_base,
                contract_ptr: None,
                orig_contract_team: None,
                orig_pd130,
                orig_pd138,
                orig_pd140,
                orig_sub_d0_ptr: sub_d0,
                orig_sub_d0_slot0: Some(slot0),
                squad_backups,
                finance_backups: Vec::new(),
                injected_offer: None,
                stats_backup: None,
                orig_prev_club_ptr: None,
                orig_contract_start_date: None,
                orig_contract_joined_date: None,
                past_transfer_backups: Vec::new(),
            },
        );
    }

    let state = read_live_transfer_state(driver, table_base, uid, Some(ptrs.person_ptr))?;
    let (d, y) = resolve_live_date(driver, Some(table_base)).unwrap_or((1, 2024));
    let updated_record = extract_single_player(driver, ptrs.person_ptr, d, y);
    Ok((
        TransferActionResult {
            success: true,
            action: "terminate_loan".to_string(),
            message: format!("Terminated loan for {}", state.full_name),
            state: Some(state),
        },
        updated_record,
    ))
}

pub fn revert_last_transfer_action(
    driver: &ProcessHandle,
    module_base: u64,
    table_base: u64,
    uid: u32,
) -> Result<(TransferActionResult, Option<PlayerRecord>), String> {
    let snap = undo_stack()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&uid)
        .ok_or_else(|| format!("No transfer undo snapshot available for UID {}", uid))?;

    verify_uid_before_write(driver, snap.person_ptr, snap.uid)?;

    // Cancel injected offer if present
    if let Some(ref inj) = snap.injected_offer {
        let _ = cancel_injected_offer(driver, module_base, inj);
    }

    if let Some((pb, prev_c)) = snap.orig_prev_club_ptr {
        let _ = write_u64_val(driver, pb + PERSON_PREV_CLUB_OFF, prev_c);
    }
    if let Some((cp, b)) = snap.orig_contract_start_date {
        let _ = driver.write_bytes_protected(cp + CONTRACT_START_DATE_OFF, &b);
    }
    if let Some((cp, b)) = snap.orig_contract_joined_date {
        let _ = driver.write_bytes_protected(cp + CONTRACT_JOINED_DATE_OFF, &b);
    }
    for ptb in &snap.past_transfer_backups {
        let mut hdr = [0u8; 24];
        hdr[0..8].copy_from_slice(&ptb.orig_vs.to_le_bytes());
        hdr[8..16].copy_from_slice(&ptb.orig_ve.to_le_bytes());
        hdr[16..24].copy_from_slice(&ptb.orig_vc.to_le_bytes());
        let _ = driver.write_bytes_protected(ptb.vec_addr, &hdr);
        if !ptb.reallocated {
            let _ = write_u64_val(driver, ptb.orig_ve, 0);
        }
    }
    if let Some(ref sb) = snap.stats_backup {
        if is_valid_ptr(sb.stats_ptr) && !sb.orig_bytes.is_empty() {
            let _ = driver.write_bytes_protected(sb.stats_ptr, &sb.orig_bytes);
        }
    }

    if let (Some(cp), Some(orig_ct)) = (snap.contract_ptr, snap.orig_contract_team) {
        write_u64_val(driver, cp + 0x10, orig_ct)?;
    }

    write_u64_val(driver, snap.pd_base + 0x130, snap.orig_pd130)?;
    write_u64_val(driver, snap.pd_base + 0x138, snap.orig_pd138)?;
    write_u64_val(driver, snap.pd_base + 0x140, snap.orig_pd140)?;

    write_u64_val(driver, snap.person_ptr + 0xD0, snap.orig_sub_d0_ptr)?;
    if is_valid_ptr(snap.orig_sub_d0_ptr) {
        if let Some(slot0) = snap.orig_sub_d0_slot0 {
            write_u64_val(driver, snap.orig_sub_d0_ptr, slot0)?;
        }
    }

    for sb in snap.squad_backups.into_iter().rev() {
        if is_valid_ptr(sb.orig_start) && !sb.orig_bytes.is_empty() {
            driver.write_bytes_protected(sb.orig_start, &sb.orig_bytes)?;
        }
        write_u64_val(driver, sb.team_ptr + 0x038, sb.orig_start)?;
        write_u64_val(driver, sb.team_ptr + 0x040, sb.orig_end)?;
        write_u64_val(driver, sb.team_ptr + 0x048, sb.orig_cap)?;
    }

    for fb in snap.finance_backups {
        write_i32_val(driver, fb.fin_ptr + 0x14, fb.orig_bank)?;
        if let Some(tb) = fb.orig_tb {
            write_i32_val(driver, fb.fin_ptr + 0x7CC, tb)?;
        }
        if let Some(mb) = fb.orig_month_bought {
            write_i32_val(driver, fb.fin_ptr + CLUB_FIN_MONTH_BOUGHT_OFF, mb)?;
        }
        if let Some(sb) = fb.orig_season_bought {
            write_i32_val(driver, fb.fin_ptr + CLUB_FIN_SEASON_BOUGHT_OFF, sb)?;
        }
        if let Some(ms) = fb.orig_month_sold {
            write_i32_val(driver, fb.fin_ptr + CLUB_FIN_MONTH_SOLD_OFF, ms)?;
        }
        if let Some(ss) = fb.orig_season_sold {
            write_i32_val(driver, fb.fin_ptr + CLUB_FIN_SEASON_SOLD_OFF, ss)?;
        }
    }

    let state = read_live_transfer_state(driver, table_base, uid, Some(snap.person_ptr))?;
    let (d, y) = resolve_live_date(driver, Some(table_base)).unwrap_or((1, 2024));
    let updated_record = extract_single_player(driver, snap.person_ptr, d, y);
    Ok((
        TransferActionResult {
            success: true,
            action: "revert_transfer".to_string(),
            message: format!("Reverted last transfer action for {}", state.full_name),
            state: Some(state),
        },
        updated_record,
    ))
}
