use rayon::prelude::*;
use std::collections::HashMap;
use super::development::compute_rpa;
use super::driver::ProcessHandle;
use super::scanner::resolve_global_vector;
use super::types::{PlayerRecord, PositionFamiliarity};


pub const POSITIONS_NAMES: [&str; 15] = [
    "GK", "SW", "DL", "DC", "DR", "DM", "ML", "MC", "MR", "AML", "AMC", "AMR", "STC", "WBL", "WBR",
];

// Exact 54-byte layout from TFMPlayingData.LoadFromMemory (0x896338)
pub const ATTRIBUTE_SLOTS_54: [&str; 54] = [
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

const UEFA_NATIONS: &[&str] = &[
    "Gibraltar", "Spain", "England", "France", "Germany", "Italy", "Portugal",
    "Netherlands", "Belgium", "Scotland", "Wales", "Northern Ireland", "Republic of Ireland",
    "Austria", "Switzerland", "Croatia", "Serbia", "Greece", "Turkey", "Denmark",
    "Sweden", "Norway", "Finland", "Poland", "Czech Republic", "Slovakia", "Hungary",
    "Romania", "Bulgaria", "Ukraine", "Russia", "Georgia", "Armenia", "Cyprus", "Malta",
    "Andorra", "San Marino", "Luxembourg", "Liechtenstein", "Iceland", "Faroe Islands",
    "Bosnia & Herzegovina", "Montenegro", "North Macedonia", "Albania", "Kosovo",
    "Estonia", "Latvia", "Lithuania",
];

#[inline]
fn scale_raw_100_to_20(raw: u8) -> u8 {
    ((raw as f32 / 5.0).round() as i32).clamp(1, 20) as u8
}

#[inline]
fn score_to_familiarity(score: u8) -> &'static str {
    if score >= 18 {
        "Natural"
    } else if score >= 14 {
        "Accomplished"
    } else if score >= 10 {
        "Unconvincing"
    } else {
        "Awkward"
    }
}

/// Classifies player VTable low16 and returns `(sub_offset, playing_data_offset, is_player_staff)`.
pub fn classify_player_vtable(vtable_low16: u16) -> Option<(u64, usize, bool)> {
    let is_pure_player = matches!(vtable_low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
    let is_player_staff = matches!(vtable_low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);
    if !is_pure_player && !is_player_staff {
        return None;
    }
    let is_gamepass = matches!(vtable_low16, 0x8778 | 0x8138);
    let (sub_offset, playing_data_offset) = if is_gamepass {
        (if is_player_staff { 0x2C0u64 } else { 0x1D0u64 }, 0x160usize)
    } else {
        (if is_player_staff { 0x368u64 } else { 0x278u64 }, 0x208usize)
    };
    Some((sub_offset, playing_data_offset, is_player_staff))
}

pub fn extract_single_player(
    driver: &ProcessHandle,
    person_ptr: u64,
    current_day: u16,
    current_year: u16,
) -> Option<PlayerRecord> {
    if person_ptr < 0x10000 || person_ptr > 0x7FFFFFFFFFFF {
        return None;
    }

    let person_buf = driver.read_bytes(person_ptr, 0x16C)?;
    let uid = u32::from_le_bytes([person_buf[0x0C], person_buf[0x0D], person_buf[0x0E], person_buf[0x0F]]);
    if uid == 0 {
        return None;
    }

    let vtable_person = u64::from_le_bytes([
        person_buf[0], person_buf[1], person_buf[2], person_buf[3],
        person_buf[4], person_buf[5], person_buf[6], person_buf[7]
    ]);
    let vtable_low16 = (vtable_person & 0xFFFF) as u16;
    let (sub_offset, playing_data_offset, _) = classify_player_vtable(vtable_low16)?;

    if person_ptr <= sub_offset {
        return None;
    }
    let player_data_base = person_ptr - sub_offset;
    let player_buf = driver.read_bytes(player_data_base, 0x458)?;

    let weight_kg = u16::from_le_bytes([player_buf[0x14C], player_buf[0x14D]]);
    let height_cm = u16::from_le_bytes([player_buf[0x14E], player_buf[0x14F]]);
    let display_value = i32::from_le_bytes([player_buf[0x1D0], player_buf[0x1D1], player_buf[0x1D2], player_buf[0x1D3]]);

    // CA (+0x200), PA (+0x202), Condition (+0x1F8), Sharpness (+0x1F4)
    let ca = (u16::from_le_bytes([player_buf[0x200], player_buf[0x201]]).min(200)) as u8;
    let pa = (u16::from_le_bytes([player_buf[0x202], player_buf[0x203]]).min(200)) as u8;
    let raw_condition = i16::from_le_bytes([player_buf[0x1F8], player_buf[0x1F9]]).max(0) as u16;
    let condition = ((raw_condition as f32 / 10000.0) * 100.0).round().clamp(0.0, 100.0) as u8;

    let raw_sharpness = i16::from_le_bytes([player_buf[0x1F4], player_buf[0x1F5]]).max(0) as u16;
    let sharpness = ((raw_sharpness as f32 / 10000.0) * 100.0).round().clamp(0.0, 100.0) as u8;

    // 15 Positions at playing_data_offset (+0x208..+0x216): merge SW -> DC, sort descending by rating
    let mut best_pos_name = "MC".to_string();
    let mut best_pos_score = 0u8;
    let mut pos_ratings: HashMap<String, u8> = HashMap::new();
    for (i, &raw_name) in POSITIONS_NAMES.iter().enumerate() {
        let pos_name = if raw_name == "SW" { "DC" } else { raw_name };
        let rating = player_buf[playing_data_offset + i].min(20);
        if rating > best_pos_score {
            best_pos_score = rating;
            best_pos_name = pos_name.to_string();
        }
        if rating >= 10 {
            pos_ratings
                .entry(pos_name.to_string())
                .and_modify(|e| *e = (*e).max(rating))
                .or_insert(rating);
        }
    }

    let mut positions: Vec<PositionFamiliarity> = pos_ratings
        .into_iter()
        .map(|(position, rating)| PositionFamiliarity {
            position,
            rating,
            familiarity: score_to_familiarity(rating).to_string(),
        })
        .collect();
    positions.sort_by(|a, b| b.rating.cmp(&a.rating).then_with(|| a.position.cmp(&b.position)));
    if positions.is_empty() {
        let fallback_rating = best_pos_score.max(14);
        positions.push(PositionFamiliarity {
            position: best_pos_name,
            rating: fallback_rating,
            familiarity: "Natural".to_string(),
        });
    }

    // Parse all 54 attributes at playing_data_offset + 0x0F (+0x217..+0x24C)
    let attr_start = playing_data_offset + 0x0F;
    let mut attributes = HashMap::with_capacity(64);
    for (i, &attr_name) in ATTRIBUTE_SLOTS_54.iter().enumerate() {
        let raw_val = player_buf[attr_start + i];
        attributes.insert(attr_name.to_string(), scale_raw_100_to_20(raw_val));
    }
    if let Some(&fk) = attributes.get("freeKickTaking") {
        attributes.insert("freeKicks".to_string(), fk);
    }
    if let Some(&pu) = attributes.get("tendencyToPunch") {
        attributes.insert("punching".to_string(), pu);
    }

    let left_foot = *attributes.get("leftFoot").unwrap_or(&10);
    let right_foot = *attributes.get("rightFoot").unwrap_or(&10);

    // Hidden Personality Attributes (+0x78..+0x7F)
    let adaptability = person_buf[0x78].clamp(1, 20);
    let ambition = person_buf[0x79].clamp(1, 20);
    let loyalty = person_buf[0x7A].clamp(1, 20);
    let pressure = person_buf[0x7B].clamp(1, 20);
    let professionalism = person_buf[0x7C].clamp(1, 20);
    let sportsmanship = person_buf[0x7D].clamp(1, 20);
    let temperament = person_buf[0x7E].clamp(1, 20);
    let controversy = person_buf[0x7F].clamp(1, 20);

    attributes.insert("adaptability".to_string(), adaptability);
    attributes.insert("ambition".to_string(), ambition);
    attributes.insert("loyalty".to_string(), loyalty);
    attributes.insert("pressure".to_string(), pressure);
    attributes.insert("professionalism".to_string(), professionalism);
    attributes.insert("sportsmanship".to_string(), sportsmanship);
    attributes.insert("temperament".to_string(), temperament);
    attributes.insert("controversy".to_string(), controversy);

    // Resolve name from TFMPerson string table pointers (+0x48, +0x58, +0x60, +0x68)
    let direct_name_ptr = u64::from_le_bytes([
        person_buf[0x48], person_buf[0x49], person_buf[0x4A], person_buf[0x4B],
        person_buf[0x4C], person_buf[0x4D], person_buf[0x4E], person_buf[0x4F],
    ]);
    let first_entry_ptr = u64::from_le_bytes([
        person_buf[0x58], person_buf[0x59], person_buf[0x5A], person_buf[0x5B],
        person_buf[0x5C], person_buf[0x5D], person_buf[0x5E], person_buf[0x5F],
    ]);
    let last_entry_ptr = u64::from_le_bytes([
        person_buf[0x60], person_buf[0x61], person_buf[0x62], person_buf[0x63],
        person_buf[0x64], person_buf[0x65], person_buf[0x66], person_buf[0x67],
    ]);
    let common_entry_ptr = u64::from_le_bytes([
        person_buf[0x68], person_buf[0x69], person_buf[0x6A], person_buf[0x6B],
        person_buf[0x6C], person_buf[0x6D], person_buf[0x6E], person_buf[0x6F],
    ]);

    let first_name = if first_entry_ptr > 0x1000000 {
        driver.read_u64(first_entry_ptr).map(|p| driver.read_fm_string(p)).unwrap_or_default()
    } else {
        String::new()
    };
    let last_name = if last_entry_ptr > 0x1000000 {
        driver.read_u64(last_entry_ptr).map(|p| driver.read_fm_string(p)).unwrap_or_default()
    } else {
        String::new()
    };
    let common_name = if common_entry_ptr > 0x1000000 {
        driver.read_u64(common_entry_ptr).map(|p| driver.read_fm_string(p)).unwrap_or_default()
    } else {
        String::new()
    };
    let legal_name_str = driver.read_fm_string(direct_name_ptr);
    let legal_full_name = if !legal_name_str.is_empty() { Some(legal_name_str.clone()) } else { None };

    let mut full_name = if !common_name.is_empty() {
        common_name
    } else if !first_name.is_empty() || !last_name.is_empty() {
        format!("{} {}", first_name, last_name).trim().to_string()
    } else {
        legal_name_str
    };
    if full_name.is_empty() {
        full_name = format!("Player {}", uid);
    }

    // Nationality (+0x70 -> Nation struct: +0x18 name ptr, +0x28 3-letter code ptr)
    let nation_ptr = u64::from_le_bytes([
        person_buf[0x70], person_buf[0x71], person_buf[0x72], person_buf[0x73],
        person_buf[0x74], person_buf[0x75], person_buf[0x76], person_buf[0x77],
    ]);
    let mut nationality = String::new();
    let mut nation_code = String::new();
    if nation_ptr > 0x1000000 && nation_ptr < 0x7FFFFFFFFFFF {
        if let Some(n_buf) = driver.read_bytes(nation_ptr, 0x38) {
            let n_str_ptr = u64::from_le_bytes([
                n_buf[0x18], n_buf[0x19], n_buf[0x1A], n_buf[0x1B],
                n_buf[0x1C], n_buf[0x1D], n_buf[0x1E], n_buf[0x1F],
            ]);
            let c_str_ptr = u64::from_le_bytes([
                n_buf[0x28], n_buf[0x29], n_buf[0x2A], n_buf[0x2B],
                n_buf[0x2C], n_buf[0x2D], n_buf[0x2E], n_buf[0x2F],
            ]);
            nationality = driver.read_fm_string(n_str_ptr);
            nation_code = driver.read_fm_string(c_str_ptr);
        }
    }
    let is_eu_national = !nationality.is_empty() && UEFA_NATIONS.iter().any(|&n| n.eq_ignore_ascii_case(nationality.trim()));

    // Resolve Contract (+0xC8), Loan (+0xD0), Club & Division
    let mut club_id = 0u32;
    let mut club_name = "Free Agent".to_string();
    let mut division = String::new();
    let mut wage_per_week = 0u32;
    let mut contract_expires_year = 2028u16;
    let mut contract_expiry: Option<String> = None;

    let contract_ptr = u64::from_le_bytes([
        person_buf[0xC8], person_buf[0xC9], person_buf[0xCA], person_buf[0xCB],
        person_buf[0xCC], person_buf[0xCD], person_buf[0xCE], person_buf[0xCF],
    ]);
    let loan_ptr = u64::from_le_bytes([
        person_buf[0xD0], person_buf[0xD1], person_buf[0xD2], person_buf[0xD3],
        person_buf[0xD4], person_buf[0xD5], person_buf[0xD6], person_buf[0xD7],
    ]);
    let is_on_loan = if loan_ptr >= 0x1000000 && loan_ptr < 0x7FFFFFFFFFFF {
        driver
            .read_u64(loan_ptr)
            .map(|slot0| slot0 >= 0x1000000 && slot0 < 0x7FFFFFFFFFFF)
            .unwrap_or(false)
    } else {
        false
    };

    if contract_ptr >= 0x1000000 && contract_ptr < 0x7FFFFFFFFFFF {
        if let Some(c_buf) = driver.read_bytes(contract_ptr, 0xB4) {
            let team_ptr = u64::from_le_bytes([
                c_buf[0x10], c_buf[0x11], c_buf[0x12], c_buf[0x13],
                c_buf[0x14], c_buf[0x15], c_buf[0x16], c_buf[0x17],
            ]);
            let wage = i32::from_le_bytes([c_buf[0x18], c_buf[0x19], c_buf[0x1A], c_buf[0x1B]]);
            if wage > 0 {
                wage_per_week = wage as u32;
            }
            let exp_day = u16::from_le_bytes([c_buf[0x40], c_buf[0x41]]) & 0x01FF;
            let exp_year = u16::from_le_bytes([c_buf[0x42], c_buf[0x43]]);
            if (2023..=2045).contains(&exp_year) {
                contract_expires_year = exp_year;
                if (1..=366).contains(&exp_day) {
                    let (iso, _, _) = super::calendar::format_fm_date_english(exp_day, exp_year);
                    contract_expiry = Some(iso);
                }
            }

            if team_ptr >= 0x1000000 && team_ptr < 0x7FFFFFFFFFFF {
                if let Some(t_buf) = driver.read_bytes(team_ptr, 0x68) {
                    let club_ptr = u64::from_le_bytes([
                        t_buf[0x30], t_buf[0x31], t_buf[0x32], t_buf[0x33],
                        t_buf[0x34], t_buf[0x35], t_buf[0x36], t_buf[0x37],
                    ]);
                    let div_ptr = u64::from_le_bytes([
                        t_buf[0x50], t_buf[0x51], t_buf[0x52], t_buf[0x53],
                        t_buf[0x54], t_buf[0x55], t_buf[0x56], t_buf[0x57],
                    ]);
                    if club_ptr >= 0x1000000 && club_ptr < 0x7FFFFFFFFFFF {
                        if let Some(cl_buf) = driver.read_bytes(club_ptr, 0xD0) {
                            club_id = (club_ptr & 0xFFFFFF) as u32;
                            let full_name_ptr = u64::from_le_bytes([
                                cl_buf[0xC0], cl_buf[0xC1], cl_buf[0xC2], cl_buf[0xC3],
                                cl_buf[0xC4], cl_buf[0xC5], cl_buf[0xC6], cl_buf[0xC7],
                            ]);
                            let short_name_ptr = u64::from_le_bytes([
                                cl_buf[0xC8], cl_buf[0xC9], cl_buf[0xCA], cl_buf[0xCB],
                                cl_buf[0xCC], cl_buf[0xCD], cl_buf[0xCE], cl_buf[0xCF],
                            ]);
                            let cl_full = driver.read_fm_string(full_name_ptr);
                            let cl_short = driver.read_fm_string(short_name_ptr);
                            if !cl_short.is_empty() {
                                club_name = cl_short;
                            } else if !cl_full.is_empty() {
                                club_name = cl_full;
                            }
                        }
                    }
                    if div_ptr >= 0x1000000 && div_ptr < 0x7FFFFFFFFFFF {
                        if let Some(d_buf) = driver.read_bytes(div_ptr, 0x58) {
                            let d_name_ptr = u64::from_le_bytes([
                                d_buf[0x40], d_buf[0x41], d_buf[0x42], d_buf[0x43],
                                d_buf[0x44], d_buf[0x45], d_buf[0x46], d_buf[0x47],
                            ]);
                            division = driver.read_fm_string(d_name_ptr);
                        }
                    }
                }
            }
        }
    }

    let determination = *attributes.get("determination").unwrap_or(&12);
    let personality = if professionalism >= 18 && ambition >= 14 {
        "Model Professional".to_string()
    } else if professionalism >= 15 {
        "Professional".to_string()
    } else if determination >= 17 && ambition >= 14 {
        "Determined".to_string()
    } else if ambition >= 16 {
        "Ambitious".to_string()
    } else if professionalism <= 9 {
        "Slack".to_string()
    } else {
        "Balanced".to_string()
    };

    let birth_day_raw = u16::from_le_bytes([person_buf[0x44], person_buf[0x45]]) & 0x01FF;
    let birth_year = u16::from_le_bytes([person_buf[0x46], person_buf[0x47]]);

    let age = if birth_year >= 1950 && (birth_year as i32) <= (current_year as i32) {
        let diff = (current_year as i32) - (birth_year as i32);
        let calc_age = if current_day >= birth_day_raw { diff } else { (diff - 1).max(0) };
        (calc_age as u8).clamp(14, 55)
    } else {
        24u8
    };

    let rpa = compute_rpa(ca as u16, pa as u16, ambition, professionalism, age as i32) as f32;

    Some(PlayerRecord {
        id: uid,
        person_address: person_ptr,
        full_name,
        legal_full_name,
        club_id,
        club_name,
        division,
        age,
        ca,
        pa,
        rpa,
        nationality,
        nation_code,
        is_eu_national,
        condition,
        sharpness,
        wage_per_week,
        display_value,
        height_cm,
        weight_kg,
        contract_expires_year,
        contract_expiry,
        is_on_loan,
        positions,
        left_foot,
        right_foot,
        personality,
        attributes,
    })

}

pub fn scan_all_players(
    driver: &ProcessHandle,
    table_base: u64,
    mut progress_cb: impl FnMut(&str, usize, usize),
) -> Vec<PlayerRecord> {
    let (current_day, current_year) = super::calendar::resolve_live_date(driver, Some(table_base)).unwrap_or((182, 2024));

    progress_cb("vectors", 0, 100);
    let (v_start, v_end, count) = match resolve_global_vector(driver, table_base, 0xB8) {
        Some(v) => v,
        None => return Vec::new(),
    };

    if count == 0 {
        return Vec::new();
    }

    progress_cb("parsing_players", 0, count);

    // Read contiguous 8-byte pointer array
    let bytes_to_read = (v_end - v_start) as usize;
    let raw_bytes = match driver.read_bytes(v_start, bytes_to_read) {
        Some(b) => b,
        None => return Vec::new(),
    };

    let mut person_ptrs = Vec::with_capacity(count);
    for chunk in raw_bytes.chunks_exact(8) {
        let ptr = u64::from_le_bytes([
            chunk[0], chunk[1], chunk[2], chunk[3],
            chunk[4], chunk[5], chunk[6], chunk[7],
        ]);
        if ptr >= 0x10000 && ptr <= 0x7FFFFFFFFFFF {
            person_ptrs.push(ptr);
        }
    }

    // Rayon parallel extraction
    let players: Vec<PlayerRecord> = person_ptrs
        .par_iter()
        .filter_map(|&ptr| extract_single_player(driver, ptr, current_day, current_year))
        .collect();

    progress_cb("completed", players.len(), count);
    players
}

pub fn extract_club_players_fast(
    driver: &ProcessHandle,
    table_base: u64,
    target_club_id: u32,
    target_club_name: Option<&str>,
) -> Vec<PlayerRecord> {
    let (current_day, current_year) = super::calendar::resolve_live_date(driver, Some(table_base)).unwrap_or((7, 2037));
    let (v_start, v_end, count) = match resolve_global_vector(driver, table_base, 0xB8) {
        Some(v) => v,
        None => return Vec::new(),
    };
    if count == 0 {
        return Vec::new();
    }

    let bytes_to_read = (v_end - v_start) as usize;
    let raw_bytes = match driver.read_bytes(v_start, bytes_to_read) {
        Some(b) => b,
        None => return Vec::new(),
    };

    let mut person_ptrs = Vec::with_capacity(count);
    for chunk in raw_bytes.chunks_exact(8) {
        let ptr = u64::from_le_bytes([
            chunk[0], chunk[1], chunk[2], chunk[3],
            chunk[4], chunk[5], chunk[6], chunk[7],
        ]);
        if ptr >= 0x10000 && ptr <= 0x7FFFFFFFFFFF {
            person_ptrs.push(ptr);
        }
    }

    let squad: Vec<PlayerRecord> = person_ptrs
        .par_iter()
        .filter_map(|&ptr| {
            let p = extract_single_player(driver, ptr, current_day, current_year)?;
            let matches_id = target_club_id > 0 && p.club_id == target_club_id;
            let matches_name = target_club_name
                .map(|name| !name.is_empty() && (p.club_name.eq_ignore_ascii_case(name) || p.club_name.contains(name)))
                .unwrap_or(false);
            if matches_id || matches_name {
                Some(p)
            } else {
                None
            }
        })
        .collect();

    squad
}
