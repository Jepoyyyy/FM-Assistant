use std::collections::HashMap;
use super::types::{MatchDifferentialReport, MatchSnapshotT1};

pub fn calculate_per_90(raw: i32, minutes_played: u16) -> f32 {
    let mins = (minutes_played as f32).max(1.0);
    ((raw as f32 * 90.0) / mins * 100.0).round() / 100.0
}

pub fn compare_snapshots(
    snapshot_t1: &MatchSnapshotT1,
    counters_t2: &HashMap<String, i32>,
    minutes_delta: u16,
) -> MatchDifferentialReport {
    let mut delta_counters = HashMap::new();
    let mut metrics_per_90 = HashMap::new();

    for (key, &val_t2) in counters_t2 {
        let val_t1 = snapshot_t1.raw_counters_t1.get(key).copied().unwrap_or(0);
        let delta = val_t2 - val_t1;
        delta_counters.insert(key.clone(), delta);
        metrics_per_90.insert(format!("{}/90", key), calculate_per_90(delta, minutes_delta));
    }

    MatchDifferentialReport {
        player_id: snapshot_t1.target_player_id,
        player_name: format!("Player {}", snapshot_t1.target_player_id),
        minutes_played_delta: minutes_delta,
        delta_counters,
        metrics_per_90,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_per_90() {
        assert_eq!(calculate_per_90(2, 90), 2.0);
        assert_eq!(calculate_per_90(3, 45), 6.0);
    }
}
