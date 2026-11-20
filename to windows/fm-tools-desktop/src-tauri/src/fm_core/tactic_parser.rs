use super::driver::ProcessHandle;
use super::types::LiveTacticResponse;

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

pub fn read_live_tactic(_driver: &ProcessHandle, _table_base: u64) -> Option<LiveTacticResponse> {
    // Live MSVC RTTI proved table_base - 0x70 is .?AVNEXT_SALE_PERCENTAGE_INFO@db@@, not tactics.
    // Real candidate HUMAN_NON_PLAYER + 0x1F8 -> TACTIC_EDIT_SESSION is pending dedicated T1 vs T2 field mapping.
    None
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
