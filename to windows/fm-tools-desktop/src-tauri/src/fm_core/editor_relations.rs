use rayon::prelude::*;
use std::collections::HashSet;

use super::driver::ProcessHandle;
use super::modifier::Vec1UndoBackup;
use super::scanner::resolve_global_vector;
use super::types::{EditorClubOption, EditorNationOption, PlayerEditorPatchPayload};

pub const REL_TYPE_2ND_NAT: u16 = 0x0908;
pub const REL_TYPE_HGN: u16 = 0x4608;
pub const REL_TYPE_HGC: u16 = 0x4801;
pub const REL_TYPE_CAP_ELIG: u16 = 0x6808;
pub const REL_TYPE_DISPOSABLE_4700: u16 = 0x4700;

pub const FLAG_2ND_NAT: u64 = 0xFF00_5064_0908_0000;
pub const FLAG_HGN: u64 = 0xFF00_FF01_4608_0000;
pub const FLAG_HGC: u64 = 0xFF00_FF01_4801_0000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Vec1RawEntry {
    pub target_ptr: u64,
    pub flags: u64,
}

impl Vec1RawEntry {
    #[inline]
    pub fn rel_type(self) -> u16 {
        ((self.flags >> 16) & 0xFFFF) as u16
    }

    pub fn from_bytes(sl: &[u8]) -> Option<Self> {
        if sl.len() < 16 {
            return None;
        }
        Some(Self {
            target_ptr: u64::from_le_bytes(sl[0..8].try_into().ok()?),
            flags: u64::from_le_bytes(sl[8..16].try_into().ok()?),
        })
    }

    pub fn to_bytes(self) -> [u8; 16] {
        let mut out = [0u8; 16];
        out[0..8].copy_from_slice(&self.target_ptr.to_le_bytes());
        out[8..16].copy_from_slice(&self.flags.to_le_bytes());
        out
    }
}

fn is_disposable_slot(entry: &Vec1RawEntry) -> bool {
    entry.rel_type() == REL_TYPE_DISPOSABLE_4700 || (entry.target_ptr == 0 && entry.flags == 0)
}

fn dedup_non_zero_ptrs(ptrs: &[u64]) -> Vec<u64> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(ptrs.len());
    for &p in ptrs {
        if p != 0 && seen.insert(p) {
            out.push(p);
        }
    }
    out
}

/// Pure allocator that updates `Vec1` entries for Second Nationality (`0x0908`),
/// HGN (`0x4608`), HGC (`0x4801`), and optional foreign cap cleanup (`0x6808`)
/// strictly within `[0..capacity]` without overflowing the heap allocation.
pub fn compute_updated_vec1_entries(
    current: &[Vec1RawEntry],
    capacity: usize,
    second_nation_ptrs: Option<&[u64]>,
    hgn_nation_ptrs: Option<&[u64]>,
    hgc_club_ptrs: Option<&[u64]>,
    clear_foreign_cap_relations: bool,
) -> Result<Vec<Vec1RawEntry>, String> {
    let mut entries = current.to_vec();

    if clear_foreign_cap_relations {
        entries.retain(|e| e.rel_type() != REL_TYPE_CAP_ELIG);
    }

    let specs: [(u16, u64, Option<&[u64]>); 3] = [
        (REL_TYPE_2ND_NAT, FLAG_2ND_NAT, second_nation_ptrs),
        (REL_TYPE_HGN, FLAG_HGN, hgn_nation_ptrs),
        (REL_TYPE_HGC, FLAG_HGC, hgc_club_ptrs),
    ];

    let mut pending_inserts: Vec<(u64, u64)> = Vec::new();
    let mut indices_to_remove: Vec<usize> = Vec::new();

    for (rel_type, default_flags, desired_opt) in specs {
        let Some(desired_raw) = desired_opt else {
            continue;
        };
        let desired = dedup_non_zero_ptrs(desired_raw);
        let existing_indices: Vec<usize> = entries
            .iter()
            .enumerate()
            .filter_map(|(idx, e)| if e.rel_type() == rel_type { Some(idx) } else { None })
            .collect();

        let matched = existing_indices.len().min(desired.len());
        for i in 0..matched {
            let slot_idx = existing_indices[i];
            entries[slot_idx].target_ptr = desired[i];
            if entries[slot_idx].flags == 0 {
                entries[slot_idx].flags = default_flags;
            }
        }

        if existing_indices.len() > desired.len() {
            for &extra_idx in &existing_indices[desired.len()..] {
                indices_to_remove.push(extra_idx);
            }
        } else if desired.len() > existing_indices.len() {
            for &ptr in &desired[existing_indices.len()..] {
                pending_inserts.push((ptr, default_flags));
            }
        }
    }

    if !indices_to_remove.is_empty() {
        indices_to_remove.sort_unstable();
        indices_to_remove.dedup();
        for idx in indices_to_remove.into_iter().rev() {
            entries.remove(idx);
        }
    }

    for (target_ptr, flags) in pending_inserts {
        if entries.len() < capacity {
            entries.push(Vec1RawEntry { target_ptr, flags });
        } else if let Some(free_idx) = entries.iter().position(is_disposable_slot) {
            entries[free_idx] = Vec1RawEntry { target_ptr, flags };
        } else {
            return Err(format!(
                "Vec1 relation capacity exceeded ({}/{}) with no disposable 0x4700/null slots available",
                entries.len(),
                capacity
            ));
        }
    }

    Ok(entries)
}

#[inline]
fn is_valid_heap_ptr(ptr: u64) -> bool {
    (0x1000000..=0x7FFFFFFFFFFF).contains(&ptr)
}

pub fn list_live_nations(driver: &ProcessHandle, table_base: u64) -> Result<Vec<EditorNationOption>, String> {
    let (v_start, _v_end, count) = resolve_global_vector(driver, table_base, 0x78)
        .ok_or_else(|| "Failed to resolve FM24 NationsVector (+0x78)".to_string())?;
    let ptr_bytes = driver
        .read_bytes(v_start, count * 8)
        .ok_or_else(|| "Failed to read NationsVector buffer".to_string())?;

    let ptrs: Vec<u64> = ptr_bytes
        .chunks_exact(8)
        .filter_map(|c| {
            let p = u64::from_le_bytes(c.try_into().ok()?);
            if is_valid_heap_ptr(p) { Some(p) } else { None }
        })
        .collect();

    let mut seen = HashSet::new();
    let mut nations: Vec<EditorNationOption> = Vec::with_capacity(ptrs.len());

    for nation_ptr in ptrs {
        if !seen.insert(nation_ptr) {
            continue;
        }
        let Some(n_buf) = driver.read_bytes(nation_ptr, 0x38) else {
            continue;
        };
        let n_str_ptr = u64::from_le_bytes(n_buf[0x18..0x20].try_into().unwrap());
        let c_str_ptr = u64::from_le_bytes(n_buf[0x28..0x30].try_into().unwrap());
        let name = driver.read_fm_string(n_str_ptr);
        if name.trim().is_empty() {
            continue;
        }
        let code = driver.read_fm_string(c_str_ptr);
        nations.push(EditorNationOption {
            nation_ptr,
            name,
            code,
        });
    }

    nations.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(nations)
}

pub fn list_live_clubs(driver: &ProcessHandle, table_base: u64) -> Result<Vec<EditorClubOption>, String> {
    let (v_start, _v_end, count) = resolve_global_vector(driver, table_base, 0x60)
        .ok_or_else(|| "Failed to resolve FM24 ClubsVector (+0x60)".to_string())?;
    let ptr_bytes = driver
        .read_bytes(v_start, count * 8)
        .ok_or_else(|| "Failed to read ClubsVector buffer".to_string())?;

    let mut seen = HashSet::with_capacity(count);
    let mut unique_ptrs: Vec<u64> = Vec::with_capacity(count);
    for c in ptr_bytes.chunks_exact(8) {
        let p = u64::from_le_bytes([c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7]]);
        if is_valid_heap_ptr(p) && seen.insert(p) {
            unique_ptrs.push(p);
        }
    }

    let mut clubs: Vec<EditorClubOption> = unique_ptrs
        .par_iter()
        .filter_map(|&club_ptr| {
            let cl_buf = driver.read_bytes(club_ptr, 0xD0)?;
            let full_ptr = u64::from_le_bytes(cl_buf[0xC0..0xC8].try_into().ok()?);
            let short_ptr = u64::from_le_bytes(cl_buf[0xC8..0xD0].try_into().ok()?);
            let full_name = driver.read_fm_string(full_ptr);
            let short_name = driver.read_fm_string(short_ptr);
            let name = if !full_name.trim().is_empty() {
                full_name
            } else {
                short_name.clone()
            };
            if name.trim().is_empty() {
                return None;
            }
            let effective_short = if !short_name.trim().is_empty() {
                short_name
            } else {
                name.clone()
            };
            Some(EditorClubOption {
                club_ptr,
                club_id: (club_ptr & 0xFFFFFF) as u32,
                name,
                short_name: effective_short,
            })
        })
        .collect();

    clubs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(clubs)
}

fn validate_relation_ptrs(ptrs_opt: Option<&Vec<u64>>, label: &str) -> Result<(), String> {
    if let Some(ptrs) = ptrs_opt {
        for &p in ptrs {
            if !is_valid_heap_ptr(p) {
                return Err(format!("Invalid {} target pointer: 0x{:X}", label, p));
            }
        }
    }
    Ok(())
}

pub fn apply_relations_patch(
    driver: &ProcessHandle,
    person_ptr: u64,
    payload: &PlayerEditorPatchPayload,
) -> Result<(u32, Option<Vec1UndoBackup>), String> {
    let mut patch_count = 0u32;

    if let Some(nation_ptr) = payload.primary_nation_ptr {
        if !is_valid_heap_ptr(nation_ptr) {
            return Err(format!("Invalid primary nation pointer: 0x{:X}", nation_ptr));
        }
        let n_name = driver
            .read_u64(nation_ptr + 0x18)
            .map(|p| driver.read_fm_string(p))
            .unwrap_or_default();
        if n_name.trim().is_empty() {
            return Err(format!("Target nation pointer 0x{:X} did not resolve to a valid Nation", nation_ptr));
        }
        driver.write_bytes_protected(person_ptr + 0x70, &nation_ptr.to_le_bytes())?;
        patch_count += 1;
    }

    let wants_vec1_edit = payload.second_nation_ptrs.is_some()
        || payload.hgn_nation_ptrs.is_some()
        || payload.hgc_club_ptrs.is_some()
        || payload.clear_foreign_cap_relations == Some(true);

    let mut vec1_backup = None;

    if wants_vec1_edit {
        validate_relation_ptrs(payload.second_nation_ptrs.as_ref(), "second nationality")?;
        validate_relation_ptrs(payload.hgn_nation_ptrs.as_ref(), "HGN nation")?;
        validate_relation_ptrs(payload.hgc_club_ptrs.as_ref(), "HGC club")?;

        let sub80 = driver
            .read_u64(person_ptr + 0x80)
            .filter(|&p| is_valid_heap_ptr(p))
            .ok_or_else(|| "Player has no valid Vec1 (+0x80) relation container".to_string())?;

        let vs = driver
            .read_u64(sub80)
            .filter(|&p| is_valid_heap_ptr(p))
            .ok_or_else(|| "Invalid Vec1 start pointer".to_string())?;
        let ve = driver
            .read_u64(sub80 + 8)
            .ok_or_else(|| "Failed to read Vec1 end pointer".to_string())?;
        let vc = driver
            .read_u64(sub80 + 16)
            .ok_or_else(|| "Failed to read Vec1 capacity pointer".to_string())?;

        if ve < vs || vc < ve || (ve - vs) % 16 != 0 || (vc - vs) % 16 != 0 || (ve - vs) > 4096 {
            return Err("Invalid Vec1 bounds; aborted relation patch safely".to_string());
        }

        let orig_count = ((ve - vs) / 16) as usize;
        let capacity = ((vc - vs) / 16) as usize;
        let orig_bytes = if orig_count > 0 {
            driver
                .read_bytes(vs, orig_count * 16)
                .ok_or_else(|| "Failed to read Vec1 elements".to_string())?
        } else {
            Vec::new()
        };

        let orig_entries: Vec<Vec1RawEntry> = orig_bytes
            .chunks_exact(16)
            .filter_map(Vec1RawEntry::from_bytes)
            .collect();

        let updated_entries = compute_updated_vec1_entries(
            &orig_entries,
            capacity,
            payload.second_nation_ptrs.as_deref(),
            payload.hgn_nation_ptrs.as_deref(),
            payload.hgc_club_ptrs.as_deref(),
            payload.clear_foreign_cap_relations.unwrap_or(false),
        )?;

        if updated_entries != orig_entries {
            let max_slots = orig_entries.len().max(updated_entries.len());
            let mut write_buf = vec![0u8; max_slots * 16];
            for (i, entry) in updated_entries.iter().enumerate() {
                write_buf[i * 16..(i + 1) * 16].copy_from_slice(&entry.to_bytes());
            }

            if !write_buf.is_empty() {
                driver.write_bytes_protected(vs, &write_buf)?;
            }
            let new_end = vs + (updated_entries.len() as u64) * 16;
            driver.write_bytes_protected(sub80 + 8, &new_end.to_le_bytes())?;

            patch_count += 1;
            vec1_backup = Some(Vec1UndoBackup {
                sub80_addr: sub80,
                orig_start: vs,
                orig_end: ve,
                orig_bytes,
            });
        }
    }

    Ok((patch_count, vec1_backup))
}
