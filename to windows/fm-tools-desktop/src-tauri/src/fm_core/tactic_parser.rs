use super::driver::ProcessHandle;
use super::types::{LiveTacticResponse, LiveTacticSlot};

#[inline]
pub fn scale_pitch_x(raw: u8) -> f32 {
    let clamped = raw.min(20) as f32;
    12.0 + (clamped / 20.0) * 76.0
}

#[inline]
pub fn scale_pitch_y(raw: u8) -> f32 {
    let clamped = raw.min(6) as f32;
    88.0 - (clamped / 6.0) * 74.0
}

pub fn coords_to_position(x: f32, y: f32) -> String {
    if y >= 80.0 {
        return "GK".to_string();
    }
    if y >= 67.0 {
        if x <= 25.0 { return "DL".to_string(); }
        if x >= 75.0 { return "DR".to_string(); }
        return "DC".to_string();
    }
    if y >= 52.0 {
        if x <= 25.0 { return "WBL".to_string(); }
        if x >= 75.0 { return "WBR".to_string(); }
        return "DM".to_string();
    }
    if y >= 37.0 {
        if x <= 25.0 { return "ML".to_string(); }
        if x >= 75.0 { return "MR".to_string(); }
        return "MC".to_string();
    }
    if y >= 22.0 {
        if x <= 25.0 { return "AML".to_string(); }
        if x >= 75.0 { return "AMR".to_string(); }
        return "AMC".to_string();
    }
    "STC".to_string()
}

pub fn read_live_tactic(driver: &ProcessHandle, table_base: u64) -> Option<LiveTacticResponse> {
    // Tactics vector pointer at TargetTableAddress - 0x70 -> active tactic object pointer -> 1024-byte struct
    let tactic_start = driver.read_u64(table_base.wrapping_sub(0x70))?;
    if tactic_start < 0x10000 || tactic_start > 0x7FFFFFFFFFFF {
        return None;
    }

    let tactic_obj_ptr = driver.read_u64(tactic_start)?;
    if tactic_obj_ptr < 0x10000 || tactic_obj_ptr > 0x7FFFFFFFFFFF {
        return None;
    }

    let buf = driver.read_bytes(tactic_obj_ptr, 1024)?;
    let mentality = match buf[0x70] {
        0 => "very_defensive",
        1 => "defensive",
        2 => "cautious",
        3 => "balanced",
        4 => "positive",
        5 => "attacking",
        6 => "very_attacking",
        _ => "positive",
    }
    .to_string();

    let mut slots = Vec::with_capacity(11);

    for i in 0..11 {
        let offset = i * 12;
        if offset + 12 > buf.len() {
            break;
        }
        let raw_player_id = u32::from_le_bytes([buf[offset], buf[offset + 1], buf[offset + 2], buf[offset + 3]]);
        let pos_enum = buf[offset + 8];
        let raw_x = buf[offset + 9];
        let raw_y = buf[offset + 10];
        let role_duty = buf[offset + 11];

        let r = (role_duty & 0x1F) as u16;
        let role_id = if r != 0 {
            r
        } else if pos_enum != 0 {
            pos_enum as u16
        } else {
            5
        };
        let duty_id = role_duty >> 5;

        let pitch_x = scale_pitch_x(raw_x);
        let pitch_y = scale_pitch_y(raw_y);
        let position_code = coords_to_position(pitch_x, pitch_y);

        slots.push(LiveTacticSlot {
            slot_index: i as u8,
            position_code,
            pitch_x,
            pitch_y,
            assigned_player_id: if raw_player_id > 0 && raw_player_id != u32::MAX {
                Some(raw_player_id)
            } else {
                None
            },
            role_id,
            duty_id,
            mentality: mentality.clone(),
        });
    }

    Some(LiveTacticResponse {
        club_id: 1,
        club_name: "Active Club".to_string(),
        formation_name: "Live Tactic".to_string(),
        mentality,
        slots,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_pitch_scaling() {
        assert_eq!(scale_pitch_x(0), 12.0);
        assert_eq!(scale_pitch_x(20), 88.0);
        assert_eq!(scale_pitch_x(10), 50.0);

        assert_eq!(scale_pitch_y(0), 88.0);
        assert_eq!(scale_pitch_y(6), 14.0);
    }

    #[test]
    fn test_coords_to_pos() {
        assert_eq!(coords_to_position(50.0, 88.0), "GK");
        assert_eq!(coords_to_position(20.0, 74.0), "DL");
        assert_eq!(coords_to_position(80.0, 74.0), "DR");
        assert_eq!(coords_to_position(50.0, 14.0), "STC");
    }
}
