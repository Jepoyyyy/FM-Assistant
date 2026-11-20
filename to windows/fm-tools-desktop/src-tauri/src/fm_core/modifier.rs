use rayon::prelude::*;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use super::driver::ProcessHandle;
use super::player_parser::{
    classify_player_vtable, extract_single_player, ATTRIBUTE_SLOTS_54, POSITIONS_NAMES,
};
use super::scanner::resolve_global_vector;
use super::types::{
    EditorRelationEntry, LivePlayerEditorState, ModifierResult, ModifyFinancesPayload,
    ModifyPlayerPayload, PlayerEditorPatchPayload, PlayerEditorPatchResult, PlayerRecord,
};

const PERSONALITY_KEYS_8: [(&str, u64); 8] = [
    ("adaptability", 0x78),
    ("ambition", 0x79),
    ("loyalty", 0x7A),
    ("pressure", 0x7B),
    ("professionalism", 0x7C),
    ("sportsmanship", 0x7D),
    ("temperament", 0x7E),
    ("controversy", 0x7F),
];

#[derive(Clone, Debug)]
pub struct LivePlayerPtrs {
    pub uid: u32,
    pub person_ptr: u64,
    pub player_data_base: u64,
    pub is_player_staff: bool,
    pub playing_data_offset: usize,
}

#[derive(Clone, Debug)]
pub struct Vec1UndoBackup {
    pub sub80_addr: u64,
    pub orig_start: u64,
    pub orig_end: u64,
    pub orig_bytes: Vec<u8>,
}

#[derive(Clone, Debug)]
pub struct PlayerUndoSnapshot {
    pub uid: u32,
    pub person_ptr: u64,
    pub player_data_base: u64,
    pub playing_data_offset: usize,
    pub orig_player_buf: Vec<u8>,
    pub orig_person_buf: Vec<u8>,
    pub vec1_backup: Option<Vec1UndoBackup>,
}

static EDITOR_UNDO_STACK: OnceLock<Mutex<HashMap<u32, PlayerUndoSnapshot>>> = OnceLock::new();

pub fn has_undo_snapshot(uid: u32) -> bool {
    let lock = EDITOR_UNDO_STACK.get_or_init(|| Mutex::new(HashMap::new()));
    lock.lock().map(|g| g.contains_key(&uid)).unwrap_or(false)
}

pub fn store_undo_snapshot(snapshot: PlayerUndoSnapshot) {
    let lock = EDITOR_UNDO_STACK.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(mut guard) = lock.lock() {
        guard.insert(snapshot.uid, snapshot);
    }
}

pub fn take_undo_snapshot(uid: u32) -> Option<PlayerUndoSnapshot> {
    let lock = EDITOR_UNDO_STACK.get_or_init(|| Mutex::new(HashMap::new()));
    lock.lock().ok().and_then(|mut g| g.remove(&uid))
}

#[inline]
pub fn attribute_slot_index(key: &str) -> Option<usize> {
    let normalized = match key {
        "freeKicks" => "freeKickTaking",
        "punching" => "tendencyToPunch",
        _ => key,
    };
    ATTRIBUTE_SLOTS_54.iter().position(|&k| k == normalized)
}

#[inline]
pub fn personality_offset(key: &str) -> Option<u64> {
    PERSONALITY_KEYS_8
        .iter()
        .find(|&&(k, _)| k == key)
        .map(|&(_, off)| off)
}

#[inline]
pub fn position_slot_index(pos: &str) -> Option<usize> {
    let normalized = if pos == "ST" { "STC" } else { pos };
    POSITIONS_NAMES.iter().position(|&p| p == normalized)
}

fn validate_person_at(driver: &ProcessHandle, person_ptr: u64, target_uid: u32) -> Option<LivePlayerPtrs> {
    if !(0x1000000..=0x7FFFFFFFFFFF).contains(&person_ptr) {
        return None;
    }
    let header = driver.read_bytes(person_ptr, 0x10)?;
    let uid = u32::from_le_bytes([header[0x0C], header[0x0D], header[0x0E], header[0x0F]]);
    if uid != target_uid {
        return None;
    }
    let vtable = u64::from_le_bytes([
        header[0], header[1], header[2], header[3], header[4], header[5], header[6], header[7],
    ]);
    let (sub_offset, playing_data_offset, is_player_staff) =
        classify_player_vtable((vtable & 0xFFFF) as u16)?;
    if person_ptr <= sub_offset {
        return None;
    }
    Some(LivePlayerPtrs {
        uid,
        person_ptr,
        player_data_base: person_ptr - sub_offset,
        is_player_staff,
        playing_data_offset,
    })
}

pub fn resolve_live_player_ptrs(
    driver: &ProcessHandle,
    table_base: u64,
    target_uid: u32,
    hint_person_addr: Option<u64>,
) -> Result<LivePlayerPtrs, String> {
    if let Some(hint) = hint_person_addr {
        if let Some(ptrs) = validate_person_at(driver, hint, target_uid) {
            return Ok(ptrs);
        }
    }

    let (v_start, v_end, count) = resolve_global_vector(driver, table_base, 0xB8)
        .ok_or_else(|| "Failed to resolve FM24 PeopleVector".to_string())?;
    if count == 0 {
        return Err("FM24 PeopleVector is empty".to_string());
    }
    let bytes_to_read = (v_end.saturating_sub(v_start)) as usize;
    let raw = driver
        .read_bytes(v_start, bytes_to_read)
        .ok_or_else(|| "Failed to read PeopleVector memory".to_string())?;

    let found = raw
        .par_chunks_exact(8)
        .find_map_any(|ch| {
            let ptr = u64::from_le_bytes([ch[0], ch[1], ch[2], ch[3], ch[4], ch[5], ch[6], ch[7]]);
            validate_person_at(driver, ptr, target_uid)
        });

    found.ok_or_else(|| format!("Live player UID {} not found in running FM24 process", target_uid))
}

fn read_name_and_club_quick(driver: &ProcessHandle, person_buf: &[u8]) -> (String, String) {
    let direct_ptr = u64::from_le_bytes(person_buf[0x48..0x50].try_into().unwrap());
    let f_entry = u64::from_le_bytes(person_buf[0x58..0x60].try_into().unwrap());
    let l_entry = u64::from_le_bytes(person_buf[0x60..0x68].try_into().unwrap());
    let c_entry = u64::from_le_bytes(person_buf[0x68..0x70].try_into().unwrap());
    let first = if f_entry > 0x1000000 {
        driver.read_u64(f_entry).map(|p| driver.read_fm_string(p)).unwrap_or_default()
    } else {
        String::new()
    };
    let last = if l_entry > 0x1000000 {
        driver.read_u64(l_entry).map(|p| driver.read_fm_string(p)).unwrap_or_default()
    } else {
        String::new()
    };
    let common = if c_entry > 0x1000000 {
        driver.read_u64(c_entry).map(|p| driver.read_fm_string(p)).unwrap_or_default()
    } else {
        String::new()
    };
    let full_name = if !common.is_empty() {
        common
    } else if !first.is_empty() || !last.is_empty() {
        format!("{} {}", first, last).trim().to_string()
    } else {
        driver.read_fm_string(direct_ptr)
    };

    let mut club_name = "Free Agent".to_string();
    let contract_ptr = u64::from_le_bytes(person_buf[0xC8..0xD0].try_into().unwrap());
    if (0x1000000..0x7FFFFFFFFFFF).contains(&contract_ptr) {
        if let Some(team_ptr) = driver.read_u64(contract_ptr + 0x10) {
            if let Some(club_ptr) = driver.read_u64(team_ptr + 0x30) {
                if (0x1000000..0x7FFFFFFFFFFF).contains(&club_ptr) {
                    let short = driver
                        .read_u64(club_ptr + 0xC8)
                        .map(|p| driver.read_fm_string(p))
                        .unwrap_or_default();
                    let full = driver
                        .read_u64(club_ptr + 0xC0)
                        .map(|p| driver.read_fm_string(p))
                        .unwrap_or_default();
                    if !short.is_empty() {
                        club_name = short;
                    } else if !full.is_empty() {
                        club_name = full;
                    }
                }
            }
        }
    }
    (full_name, club_name)
}

fn read_vec1_summary(
    driver: &ProcessHandle,
    person_buf: &[u8],
) -> (
    usize,
    usize,
    Vec<EditorRelationEntry>,
    Vec<EditorRelationEntry>,
    Vec<EditorRelationEntry>,
    Vec<EditorRelationEntry>,
) {
    let mut sec_nats = Vec::new();
    let mut hgns = Vec::new();
    let mut hgcs = Vec::new();
    let mut caps = Vec::new();

    let sub80 = u64::from_le_bytes(person_buf[0x80..0x88].try_into().unwrap());
    if !(0x1000000..=0x7FFFFFFFFFFF).contains(&sub80) {
        return (0, 0, sec_nats, hgns, hgcs, caps);
    }
    let (Some(vs), Some(ve), Some(vc)) = (
        driver.read_u64(sub80),
        driver.read_u64(sub80 + 8),
        driver.read_u64(sub80 + 16),
    ) else {
        return (0, 0, sec_nats, hgns, hgcs, caps);
    };
    if ve < vs || vc < ve || (ve - vs) % 16 != 0 || (ve - vs) > 4096 {
        return (0, 0, sec_nats, hgns, hgcs, caps);
    }

    let count = ((ve - vs) / 16) as usize;
    let capacity = ((vc - vs) / 16) as usize;
    if count == 0 {
        return (0, capacity, sec_nats, hgns, hgcs, caps);
    }

    if let Some(buf) = driver.read_bytes(vs, count * 16) {
        for (slot_index, sl) in buf.chunks_exact(16).enumerate() {
            let target_ptr = u64::from_le_bytes(sl[0..8].try_into().unwrap());
            let flags = u64::from_le_bytes(sl[8..16].try_into().unwrap());
            let rel_type = ((flags >> 16) & 0xFFFF) as u16;

            let read_nation_name = |ptr: u64| {
                driver
                    .read_u64(ptr + 0x18)
                    .map(|p| driver.read_fm_string(p))
                    .unwrap_or_default()
            };
            let read_club_name = |ptr: u64| {
                let short = driver
                    .read_u64(ptr + 0xC8)
                    .map(|p| driver.read_fm_string(p))
                    .unwrap_or_default();
                if !short.is_empty() {
                    short
                } else {
                    driver
                        .read_u64(ptr + 0xC0)
                        .map(|p| driver.read_fm_string(p))
                        .unwrap_or_default()
                }
            };

            match rel_type {
                0x0908 => sec_nats.push(EditorRelationEntry {
                    slot_index,
                    rel_type,
                    target_ptr,
                    target_name: read_nation_name(target_ptr),
                    flags,
                }),
                0x4608 => hgns.push(EditorRelationEntry {
                    slot_index,
                    rel_type,
                    target_ptr,
                    target_name: read_nation_name(target_ptr),
                    flags,
                }),
                0x4801 | 0x6A01 => {
                    if rel_type == 0x4801 || hgcs.is_empty() {
                        hgcs.push(EditorRelationEntry {
                            slot_index,
                            rel_type,
                            target_ptr,
                            target_name: read_club_name(target_ptr),
                            flags,
                        });
                    }
                }
                0x6808 => caps.push(EditorRelationEntry {
                    slot_index,
                    rel_type,
                    target_ptr,
                    target_name: read_nation_name(target_ptr),
                    flags,
                }),
                _ => {}
            }
        }
    }

    (count, capacity, sec_nats, hgns, hgcs, caps)
}

pub fn read_live_player_editor_state_from_ptrs(
    driver: &ProcessHandle,
    ptrs: &LivePlayerPtrs,
) -> Result<LivePlayerEditorState, String> {
    let person_buf = driver
        .read_bytes(ptrs.person_ptr, 0x16C)
        .ok_or_else(|| "Failed to read TFMPerson memory".to_string())?;
    let player_buf = driver
        .read_bytes(ptrs.player_data_base, 0x458)
        .ok_or_else(|| "Failed to read TFMPlayerData memory".to_string())?;

    let (full_name, club_name) = read_name_and_club_quick(driver, &person_buf);
    let ca = u16::from_le_bytes([player_buf[0x200], player_buf[0x201]]).min(200);
    let pa = u16::from_le_bytes([player_buf[0x202], player_buf[0x203]]).min(200);
    let sharpness_raw = i16::from_le_bytes([player_buf[0x1F4], player_buf[0x1F5]]).max(0);
    let jadedness = i16::from_le_bytes([player_buf[0x1F6], player_buf[0x1F7]]);
    let cond_raw = i16::from_le_bytes([player_buf[0x1F8], player_buf[0x1F9]]).max(0);

    let condition = ((cond_raw as f32 / 100.0).round() as i32).clamp(0, 100) as u8;
    let sharpness = ((sharpness_raw as f32 / 100.0).round() as i32).clamp(0, 100) as u8;

    let mut positions = HashMap::with_capacity(15);
    let mut best_pos = "MC".to_string();
    let mut best_rating = 0u8;
    for (idx, &pos_name) in POSITIONS_NAMES.iter().enumerate() {
        let rating = player_buf[ptrs.playing_data_offset + idx].min(20);
        positions.insert(pos_name.to_string(), rating);
        let canonical_pos = if pos_name == "SW" { "DC" } else { pos_name };
        if rating > best_rating {
            best_rating = rating;
            best_pos = canonical_pos.to_string();
        }
    }

    let attr_start = ptrs.playing_data_offset + 0x0F;
    let mut attributes = HashMap::with_capacity(60);
    for (idx, &attr_key) in ATTRIBUTE_SLOTS_54.iter().enumerate() {
        let raw_val = player_buf[attr_start + idx];
        let scaled = ((raw_val as f32 / 5.0).round() as i32).clamp(1, 20) as u8;
        attributes.insert(attr_key.to_string(), scaled);
    }
    if let Some(&fk) = attributes.get("freeKickTaking") {
        attributes.insert("freeKicks".to_string(), fk);
    }
    if let Some(&pu) = attributes.get("tendencyToPunch") {
        attributes.insert("punching".to_string(), pu);
    }

    let mut personality = HashMap::with_capacity(8);
    for &(key, off) in &PERSONALITY_KEYS_8 {
        personality.insert(key.to_string(), person_buf[off as usize].clamp(1, 20));
    }

    let primary_nation_ptr = u64::from_le_bytes(person_buf[0x70..0x78].try_into().unwrap());
    let primary_nation_name = if (0x1000000..=0x7FFFFFFFFFFF).contains(&primary_nation_ptr) {
        driver
            .read_u64(primary_nation_ptr + 0x18)
            .map(|p| driver.read_fm_string(p))
            .unwrap_or_default()
    } else {
        String::new()
    };

    let (vec1_count, vec1_capacity, second_nationalities, hgn_nations, hgc_clubs, cap_relations) =
        read_vec1_summary(driver, &person_buf);

    Ok(LivePlayerEditorState {
        uid: ptrs.uid,
        person_address: ptrs.person_ptr,
        player_data_base: ptrs.player_data_base,
        full_name: if full_name.is_empty() {
            format!("Player {}", ptrs.uid)
        } else {
            full_name
        },
        club_name,
        primary_position: best_pos,
        ca,
        pa,
        condition,
        sharpness,
        jadedness,
        attributes,
        personality,
        positions,
        primary_nation_ptr,
        primary_nation_name,
        second_nationalities,
        hgn_nations,
        hgc_clubs,
        cap_relations,
        int_caps: person_buf[0x164],
        int_goals: person_buf[0x165],
        u21_caps: person_buf[0x166],
        u21_goals: person_buf[0x167],
        vec1_count,
        vec1_capacity,
        has_undo: has_undo_snapshot(ptrs.uid),
    })
}

pub fn read_live_player_editor_state(
    driver: &ProcessHandle,
    table_base: u64,
    uid: u32,
    hint_person_addr: Option<u64>,
) -> Result<LivePlayerEditorState, String> {
    let ptrs = resolve_live_player_ptrs(driver, table_base, uid, hint_person_addr)?;
    read_live_player_editor_state_from_ptrs(driver, &ptrs)
}

pub fn apply_player_editor_patch(
    driver: &ProcessHandle,
    table_base: u64,
    payload: &PlayerEditorPatchPayload,
) -> Result<(PlayerEditorPatchResult, Option<PlayerRecord>), String> {
    let ptrs = resolve_live_player_ptrs(driver, table_base, payload.uid, payload.hint_person_address)?;

    // Re-verify UID immediately before writing
    if driver.read_u32(ptrs.person_ptr + 0x0C) != Some(payload.uid) {
        return Err("UID verification mismatch right before live RAM write; aborted safely".to_string());
    }

    let orig_player_buf = driver
        .read_bytes(ptrs.player_data_base, 0x458)
        .ok_or_else(|| "Failed to snapshot pre-patch TFMPlayerData".to_string())?;
    let orig_person_buf = driver
        .read_bytes(ptrs.person_ptr, 0x16C)
        .ok_or_else(|| "Failed to snapshot pre-patch TFMPerson".to_string())?;

    let mut patch_count = 0u32;

    if let Some(ca) = payload.ca {
        if ca == 0 || ca > 200 {
            return Err("CA must be between 1 and 200".to_string());
        }
        driver.write_bytes_protected(ptrs.player_data_base + 0x200, &ca.to_le_bytes())?;
        patch_count += 1;
    }

    if let Some(pa) = payload.pa {
        if pa == 0 || pa > 200 {
            return Err("PA must be between 1 and 200".to_string());
        }
        driver.write_bytes_protected(ptrs.player_data_base + 0x202, &pa.to_le_bytes())?;
        patch_count += 1;
    }

    if let Some(cond) = payload.condition {
        let raw_cond = ((cond.min(100) as u16) * 100).min(10000);
        driver.write_bytes_protected(ptrs.player_data_base + 0x1F8, &raw_cond.to_le_bytes())?;
        patch_count += 1;
    }

    if let Some(sharp) = payload.sharpness {
        let raw_sharp = ((sharp.min(100) as u16) * 100).min(10000);
        driver.write_bytes_protected(ptrs.player_data_base + 0x1F4, &raw_sharp.to_le_bytes())?;
        patch_count += 1;
    }

    if let Some(jade) = payload.jadedness {
        let clamped_jade = jade.clamp(-2000, 2000);
        driver.write_bytes_protected(ptrs.player_data_base + 0x1F6, &clamped_jade.to_le_bytes())?;
        patch_count += 1;
    }

    if let Some(ref attrs) = payload.attributes_patch {
        let attr_start = ptrs.playing_data_offset + 0x0F;
        for (key, &val_20) in attrs {
            if let Some(slot_idx) = attribute_slot_index(key) {
                let raw_100 = (val_20.clamp(1, 20) * 5).min(100);
                driver.write_bytes_protected(
                    ptrs.player_data_base + (attr_start + slot_idx) as u64,
                    &[raw_100],
                )?;
                patch_count += 1;
            }
        }
    }

    if let Some(ref pers) = payload.personality_patch {
        for (key, &val_20) in pers {
            if let Some(off) = personality_offset(key) {
                let clamped = val_20.clamp(1, 20);
                driver.write_bytes_protected(ptrs.person_ptr + off, &[clamped])?;
                patch_count += 1;
            }
        }
    }

    if let Some(ref pos_patch) = payload.positions_patch {
        for (pos_name, &val_20) in pos_patch {
            if let Some(slot_idx) = position_slot_index(pos_name) {
                let clamped = val_20.clamp(1, 20);
                driver.write_bytes_protected(
                    ptrs.player_data_base + (ptrs.playing_data_offset + slot_idx) as u64,
                    &[clamped],
                )?;
                patch_count += 1;
            }
        }
    }

    for (val_opt, off) in [
        (payload.int_caps, 0x164u64),
        (payload.int_goals, 0x165u64),
        (payload.u21_caps, 0x166u64),
        (payload.u21_goals, 0x167u64),
    ] {
        if let Some(v) = val_opt {
            driver.write_bytes_protected(ptrs.person_ptr + off, &[v])?;
            patch_count += 1;
        }
    }

    let (rel_patches, vec1_backup) =
        super::editor_relations::apply_relations_patch(driver, ptrs.person_ptr, payload)?;
    patch_count += rel_patches;

    if patch_count > 0 {
        store_undo_snapshot(PlayerUndoSnapshot {
            uid: ptrs.uid,
            person_ptr: ptrs.person_ptr,
            player_data_base: ptrs.player_data_base,
            playing_data_offset: ptrs.playing_data_offset,
            orig_player_buf,
            orig_person_buf,
            vec1_backup,
        });
    }

    let state = read_live_player_editor_state_from_ptrs(driver, &ptrs)?;
    let (day, yr) = super::calendar::resolve_live_date(driver, Some(table_base)).unwrap_or((182, 2027));
    let refreshed_record = extract_single_player(driver, ptrs.person_ptr, day, yr);

    Ok((
        PlayerEditorPatchResult {
            success: true,
            patched_fields_count: patch_count,
            message: format!("Patched {} fields in live FM24 RAM for {}", patch_count, state.full_name),
            state: Some(state),
        },
        refreshed_record,
    ))
}

pub fn revert_player_editor_patch(
    driver: &ProcessHandle,
    table_base: u64,
    uid: u32,
) -> Result<(PlayerEditorPatchResult, Option<PlayerRecord>), String> {
    let snap = take_undo_snapshot(uid)
        .ok_or_else(|| format!("No undo snapshot available for player UID {}", uid))?;

    if driver.read_u32(snap.person_ptr + 0x0C) != Some(uid) {
        return Err("Player pointer UID mismatch during Undo; aborted safely".to_string());
    }

    let mut restored_fields = 0u32;

    // Restore sharpness, jadedness, condition, CA, PA (player_data_base + 0x1F4..0x204 = 16 bytes)
    if snap.orig_player_buf.len() >= 0x204 {
        driver.write_bytes_protected(
            snap.player_data_base + 0x1F4,
            &snap.orig_player_buf[0x1F4..0x204],
        )?;
        restored_fields += 5;
    }

    // Restore 15 positions + 54 attributes (playing_data_offset .. playing_data_offset + 0x0F + 54)
    let play_len = 0x0F + 54;
    if snap.orig_player_buf.len() >= snap.playing_data_offset + play_len {
        driver.write_bytes_protected(
            snap.player_data_base + snap.playing_data_offset as u64,
            &snap.orig_player_buf[snap.playing_data_offset..snap.playing_data_offset + play_len],
        )?;
        restored_fields += play_len as u32;
    }

    // Restore Primary Nation (+0x70..+0x78) and 8 Personality (+0x78..+0x80)
    if snap.orig_person_buf.len() >= 0x168 {
        driver.write_bytes_protected(snap.person_ptr + 0x70, &snap.orig_person_buf[0x70..0x80])?;
        driver.write_bytes_protected(snap.person_ptr + 0x164, &snap.orig_person_buf[0x164..0x168])?;
        restored_fields += 13;
    }

    // Restore Vec1 backup if relations were patched
    if let Some(ref vb) = snap.vec1_backup {
        if !vb.orig_bytes.is_empty() {
            driver.write_bytes_protected(vb.orig_start, &vb.orig_bytes)?;
        }
        driver.write_bytes_protected(vb.sub80_addr + 8, &vb.orig_end.to_le_bytes())?;
        restored_fields += 1;
    }

    let ptrs = validate_person_at(driver, snap.person_ptr, uid)
        .ok_or_else(|| "Failed to validate player after undo".to_string())?;
    let state = read_live_player_editor_state_from_ptrs(driver, &ptrs)?;
    let (day, yr) = super::calendar::resolve_live_date(driver, Some(table_base)).unwrap_or((182, 2027));
    let refreshed_record = extract_single_player(driver, snap.person_ptr, day, yr);

    Ok((
        PlayerEditorPatchResult {
            success: true,
            patched_fields_count: restored_fields,
            message: format!("Reverted {} to pre-patch snapshot", state.full_name),
            state: Some(state),
        },
        refreshed_record,
    ))
}

pub fn modify_player_data(
    driver: &ProcessHandle,
    player_data_base: u64,
    payload: &ModifyPlayerPayload,
) -> Result<ModifierResult, String> {
    if !(0x10000..=0x7FFFFFFFFFFF).contains(&player_data_base) {
        return Err("Invalid player memory base address".to_string());
    }

    let mut patch_count = 0;

    if payload.set_condition_100 {
        let cond_bytes = 10000u16.to_le_bytes();
        driver.write_bytes_protected(player_data_base + 0x1F8, &cond_bytes)?;
        patch_count += 1;
    }

    if payload.set_sharpness_100 {
        let sharp_bytes = 10000u16.to_le_bytes();
        driver.write_bytes_protected(player_data_base + 0x1F4, &sharp_bytes)?;
        patch_count += 1;
    }

    if let Some(ca) = payload.ca_override {
        if ca > 200 {
            return Err("CA cannot exceed 200".to_string());
        }
        let ca_bytes = (ca as u16).to_le_bytes();
        driver.write_bytes_protected(player_data_base + 0x200, &ca_bytes)?;
        patch_count += 1;
    }

    if let Some(pa) = payload.pa_override {
        if pa > 200 {
            return Err("PA cannot exceed 200".to_string());
        }
        let pa_bytes = (pa as u16).to_le_bytes();
        driver.write_bytes_protected(player_data_base + 0x202, &pa_bytes)?;
        patch_count += 1;
    }

    Ok(ModifierResult {
        success: true,
        patched_offsets_count: patch_count,
        message: format!("Successfully patched {} player fields safely in live RAM", patch_count),
    })
}

pub fn modify_finances(
    driver: &ProcessHandle,
    finance_base: u64,
    payload: &ModifyFinancesPayload,
) -> Result<ModifierResult, String> {
    if !(0x10000..=0x7FFFFFFFFFFF).contains(&finance_base) {
        return Err("Invalid finance memory base address".to_string());
    }

    let mut patch_count = 0;

    if let Some(balance) = payload.new_bank_balance {
        let balance_bytes = balance.to_le_bytes();
        driver.write_bytes_protected(finance_base + 0x14, &balance_bytes)?;
        patch_count += 1;
    }

    if let Some(transfer) = payload.new_transfer_budget {
        let transfer_bytes = transfer.to_le_bytes();
        driver.write_bytes_protected(finance_base + 0x1C, &transfer_bytes)?;
        patch_count += 1;
    }

    Ok(ModifierResult {
        success: true,
        patched_offsets_count: patch_count,
        message: format!("Successfully patched {} finance fields safely in live RAM", patch_count),
    })
}
