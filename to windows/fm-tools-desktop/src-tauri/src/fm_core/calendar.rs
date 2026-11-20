use super::driver::ProcessHandle;
use super::types::GameDateInfo;

pub fn format_fm_date_english(day_of_year: u16, year: u16) -> (String, String, u8) {
    if day_of_year == 0 || day_of_year > 366 || year < 1900 || year > 2100 {
        return ("2026-11-07".to_string(), "7 Nov 2026".to_string(), 11);
    }
    let is_leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
    let month_days: [u16; 12] = if is_leap {
        [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    } else {
        [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    };
    let month_names = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    let mut rem = day_of_year;
    let mut month = 1usize;
    for &md in &month_days {
        if rem <= md {
            break;
        }
        rem -= md;
        month += 1;
    }
    let m_idx = (month - 1).min(11);
    let iso = format!("{:04}-{:02}-{:02}", year, month.min(12), rem.max(1));
    let display = format!("{} {} {}", rem.max(1), month_names[m_idx], year);
    (iso, display, month as u8)
}

pub fn calculate_season(day_of_year: u16, year: u16) -> GameDateInfo {
    let (iso_date, display_date, month) = format_fm_date_english(day_of_year, year);
    let (active_season, is_pre_season) = if month >= 7 {
        (format!("{}/{}", year, year + 1), month == 7 || month == 8)
    } else {
        (format!("{}/{}", year - 1, year), false)
    };

    GameDateInfo {
        day_of_year,
        year,
        display_date,
        iso_date,
        active_season,
        is_pre_season,
    }
}

pub fn scan_live_date_fast(driver: &ProcessHandle) -> Option<(u16, u16)> {
    let mut addr = 0x70000000u64;
    let end_addr = 0x80000000u64;
    let chunk_size = 0x100000; // 1 MB chunk
    let mut found_dates: std::collections::HashMap<(u16, u16), usize> = std::collections::HashMap::new();

    while addr < end_addr {
        if let Some(buf) = driver.read_bytes(addr, chunk_size) {
            for i in (0..buf.len().saturating_sub(4)).step_by(4) {
                let day = u16::from_le_bytes([buf[i], buf[i + 1]]);
                let year = u16::from_le_bytes([buf[i + 2], buf[i + 3]]);
                if (1..=366).contains(&day) && (2024..=2040).contains(&year) {
                    *found_dates.entry((day, year)).or_insert(0) += 1;
                }
            }
        }
        addr += chunk_size as u64;
    }

    if let Some(((day, year), count)) = found_dates.iter().max_by_key(|&(_, count)| *count) {
        if *count >= 5 {
            return Some((*day, *year));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_season_summer() {
        let info = calculate_season(216, 2027); // 4 August 2027
        assert_eq!(info.active_season, "2027/2028");
        assert!(info.is_pre_season);
    }

    #[test]
    fn test_season_spring() {
        let info = calculate_season(125, 2027); // May 2027
        assert_eq!(info.active_season, "2026/2027");
        assert!(!info.is_pre_season);
    }
}
