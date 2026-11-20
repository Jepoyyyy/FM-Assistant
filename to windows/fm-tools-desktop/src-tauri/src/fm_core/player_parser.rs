use rayon::prelude::*;
use std::collections::HashMap;
use super::development::compute_rpa;
use super::driver::ProcessHandle;
use super::scanner::resolve_global_vector;
use super::types::{PlayerRecord, PositionFamiliarity};


const POSITIONS_NAMES: [&str; 15] = [
    "GK", "DR", "DL", "DC", "WBL", "WBR", "DM", "MC", "ML", "MR", "AML", "AMR", "AMC", "STC", "SW"
];

#[inline]
fn scale_raw_100_to_20(raw: u8) -> u8 {
    ((raw as f32 / 5.0).round() as i32).clamp(1, 20) as u8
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

    // Type 2 Pure Player: 0xEE78 (Steam 24.4/24.3), 0xCE28 (Steam 24.2), 0x41D8 (Epic), 0x8778 (GamePass)
    let is_pure_player = matches!(vtable_low16, 0xEE78 | 0x41D8 | 0xCE28 | 0x8778);
    // Type 3 Player-Staff: 0xECB8 (Steam 24.4), 0xEC98 (Steam 24.3), 0xCC08 (Steam 24.2), 0x45B8 (Epic), 0x8138 (GamePass)
    let is_player_staff = matches!(vtable_low16, 0xECB8 | 0xEC98 | 0x45B8 | 0xCC08 | 0x8138);

    if !is_pure_player && !is_player_staff {
        // Enforce Tahap 5: Discard all 152k non-player heap noise entities
        return None;
    }

    let sub_offset = if is_player_staff { 0x368u64 } else { 0x278u64 };

    if person_ptr <= sub_offset {
        return None;
    }
    let player_data_base = person_ptr - sub_offset;
    let player_buf = driver.read_bytes(player_data_base, 0x458)?;

    // CA (+0x200), PA (+0x202), Condition (+0x1F8)
    let ca = (u16::from_le_bytes([player_buf[0x200], player_buf[0x201]]).min(200)) as u8;
    let pa = (u16::from_le_bytes([player_buf[0x202], player_buf[0x203]]).min(200)) as u8;
    let raw_condition = u16::from_le_bytes([player_buf[0x1F8], player_buf[0x1F9]]);
    let condition = ((raw_condition as f32 / 10000.0) * 100.0).round().clamp(0.0, 100.0) as u8;

    let raw_sharpness = u16::from_le_bytes([player_buf[0x1F4], player_buf[0x1F5]]);
    let sharpness = ((raw_sharpness as f32 / 10000.0) * 100.0).round().clamp(0.0, 100.0) as u8;

    // Positions familiarity (15 positions starting at +0x208)
    let mut positions = Vec::with_capacity(15);
    for (i, &name) in POSITIONS_NAMES.iter().enumerate() {
        let rating = player_buf[0x208 + i].min(20);
        positions.push(PositionFamiliarity {
            position: name.to_string(),
            rating,
        });
    }

    let left_foot = scale_raw_100_to_20(player_buf[0x22F]);
    let right_foot = scale_raw_100_to_20(player_buf[0x230]);

    // 36 core attributes mapping
    let mut attributes = HashMap::new();
    // Physical & Pace
    attributes.insert("pace".to_string(), scale_raw_100_to_20(player_buf[0x23D]));
    attributes.insert("acceleration".to_string(), scale_raw_100_to_20(player_buf[0x239]));
    attributes.insert("stamina".to_string(), scale_raw_100_to_20(player_buf[0x23C]));
    attributes.insert("strength".to_string(), scale_raw_100_to_20(player_buf[0x23B]));
    attributes.insert("agility".to_string(), scale_raw_100_to_20(player_buf[0x245]));
    attributes.insert("balance".to_string(), scale_raw_100_to_20(player_buf[0x241]));

    // Technical (Aligned to exact ATTRIBUTE_SLOTS_54)
    attributes.insert("dribbling".to_string(), scale_raw_100_to_20(player_buf[0x218]));
    attributes.insert("finishing".to_string(), scale_raw_100_to_20(player_buf[0x219]));
    attributes.insert("heading".to_string(), scale_raw_100_to_20(player_buf[0x21A]));
    attributes.insert("passing".to_string(), scale_raw_100_to_20(player_buf[0x21E]));
    attributes.insert("tackling".to_string(), scale_raw_100_to_20(player_buf[0x220]));
    attributes.insert("vision".to_string(), scale_raw_100_to_20(player_buf[0x221]));
    attributes.insert("firstTouch".to_string(), scale_raw_100_to_20(player_buf[0x22D]));
    attributes.insert("technique".to_string(), scale_raw_100_to_20(player_buf[0x22E]));

    // Mental
    attributes.insert("anticipation".to_string(), scale_raw_100_to_20(player_buf[0x228]));
    attributes.insert("decisions".to_string(), scale_raw_100_to_20(player_buf[0x229]));
    attributes.insert("positioning".to_string(), scale_raw_100_to_20(player_buf[0x22B]));
    attributes.insert("teamwork".to_string(), scale_raw_100_to_20(player_buf[0x233]));
    attributes.insert("workRate".to_string(), scale_raw_100_to_20(player_buf[0x234]));
    attributes.insert("composure".to_string(), scale_raw_100_to_20(player_buf[0x24B]));

    // Hidden Personality Attributes (+0x78..+0x7F)
    let adaptability = person_buf[0x78].clamp(1, 20);
    let ambition = person_buf[0x79].clamp(1, 20);
    let loyalty = person_buf[0x7A].clamp(1, 20);
    let pressure = person_buf[0x7B].clamp(1, 20);
    let professionalism = person_buf[0x7C].clamp(1, 20);
    let sportsmanship = person_buf[0x7D].clamp(1, 20);
    let temperament = person_buf[0x7E].clamp(1, 20);
    let controversy = person_buf[0x7F].clamp(1, 20);

    // Competitive & Mental Hidden (+0x23E, +0x242, +0x243, +0x246, +0x247, +0x24A)
    let jumping_reach = scale_raw_100_to_20(player_buf[0x23E]);
    let bravery = scale_raw_100_to_20(player_buf[0x242]);
    let consistency = scale_raw_100_to_20(player_buf[0x243]);
    let important_matches = scale_raw_100_to_20(player_buf[0x246]);
    let injury_proneness = scale_raw_100_to_20(player_buf[0x247]);
    let determination = scale_raw_100_to_20(player_buf[0x24A]);

    attributes.insert("adaptability".to_string(), adaptability);
    attributes.insert("ambition".to_string(), ambition);
    attributes.insert("loyalty".to_string(), loyalty);
    attributes.insert("pressure".to_string(), pressure);
    attributes.insert("professionalism".to_string(), professionalism);
    attributes.insert("sportsmanship".to_string(), sportsmanship);
    attributes.insert("temperament".to_string(), temperament);
    attributes.insert("controversy".to_string(), controversy);

    attributes.insert("jumpingReach".to_string(), jumping_reach);
    attributes.insert("bravery".to_string(), bravery);
    attributes.insert("consistency".to_string(), consistency);
    attributes.insert("importantMatches".to_string(), important_matches);
    attributes.insert("injuryProneness".to_string(), injury_proneness);
    attributes.insert("determination".to_string(), determination);

    // Resolve name from string pointers
    let name_ptr = u64::from_le_bytes([
        person_buf[0x48], person_buf[0x49], person_buf[0x4A], person_buf[0x4B],
        person_buf[0x4C], person_buf[0x4D], person_buf[0x4E], person_buf[0x4F],
    ]);
    let mut full_name = driver.read_fm_string(name_ptr);
    if full_name.is_empty() {
        full_name = format!("Player {}", uid);
    }

    // Resolve Contract & Club (+0xC8)
    let mut club_id = 0u32;
    let mut club_name = "Active Club".to_string();
    let mut wage_per_week = 15000u32;
    let mut contract_expires_year = 2028u16;

    let contract_ptr = u64::from_le_bytes([
        person_buf[0xC8], person_buf[0xC9], person_buf[0xCA], person_buf[0xCB],
        person_buf[0xCC], person_buf[0xCD], person_buf[0xCE], person_buf[0xCF],
    ]);

    if contract_ptr >= 0x1000000 {
        if let Some(c_buf) = driver.read_bytes(contract_ptr, 0x50) {
            let team_ptr = u64::from_le_bytes([
                c_buf[0x10], c_buf[0x11], c_buf[0x12], c_buf[0x13],
                c_buf[0x14], c_buf[0x15], c_buf[0x16], c_buf[0x17],
            ]);
            let wage = i32::from_le_bytes([c_buf[0x18], c_buf[0x19], c_buf[0x1A], c_buf[0x1B]]);
            if wage > 0 {
                wage_per_week = wage as u32;
            }
            let exp_year = u16::from_le_bytes([c_buf[0x42], c_buf[0x43]]);
            if exp_year >= 2023 && exp_year <= 2040 {
                contract_expires_year = exp_year;
            }

            if team_ptr >= 0x1000000 {
                if let Some(t_buf) = driver.read_bytes(team_ptr, 0x40) {
                    let club_ptr = u64::from_le_bytes([
                        t_buf[0x30], t_buf[0x31], t_buf[0x32], t_buf[0x33],
                        t_buf[0x34], t_buf[0x35], t_buf[0x36], t_buf[0x37],
                    ]);
                    if club_ptr >= 0x1000000 {
                        if let Some(cl_buf) = driver.read_bytes(club_ptr, 0xD0) {
                            club_id = (club_ptr & 0xFFFFFF) as u32;
                            let full_name_ptr = u64::from_le_bytes([
                                cl_buf[0xC0], cl_buf[0xC1], cl_buf[0xC2], cl_buf[0xC3],
                                cl_buf[0xC4], cl_buf[0xC5], cl_buf[0xC6], cl_buf[0xC7],
                            ]);
                            let cl_name = driver.read_fm_string(full_name_ptr);
                            if !cl_name.is_empty() {
                                club_name = cl_name;
                            }
                        }
                    }
                }
            }
        }
    }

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
        club_id,
        club_name,
        age,
        ca,
        pa,
        rpa,
        nationality: "Spain".to_string(),
        is_eu_national: true,
        condition,
        sharpness,
        wage_per_week,
        contract_expires_year,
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
    let (current_day, current_year) = super::calendar::scan_live_date_fast(driver).unwrap_or((182, 2024));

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
    let (current_day, current_year) = super::calendar::scan_live_date_fast(driver).unwrap_or((7, 2037));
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
