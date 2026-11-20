use super::driver::ProcessHandle;
use super::types::GameDateInfo;

pub fn is_leap_year(year: u16) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}

fn month_days_for_year(year: u16) -> [u16; 12] {
    if is_leap_year(year) {
        [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    } else {
        [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    }
}

pub fn day_of_year_to_month_day(day_of_year: u16, year: u16) -> Option<(u8, u8)> {
    let max_days = if is_leap_year(year) { 366 } else { 365 };
    if day_of_year == 0 || year < 1900 || year > 2100 || day_of_year > max_days {
        return None;
    }
    let month_days = month_days_for_year(year);
    let mut rem = day_of_year;
    for (idx, &md) in month_days.iter().enumerate() {
        if rem <= md {
            return Some(((idx + 1) as u8, rem as u8));
        }
        rem -= md;
    }
    None
}

pub fn date_to_day_of_year(year: u16, month: u8, day: u8) -> Option<u16> {
    if year < 1900 || year > 2100 || !(1..=12).contains(&month) || day == 0 {
        return None;
    }
    let month_days = month_days_for_year(year);
    let m_idx = (month - 1) as usize;
    if (day as u16) > month_days[m_idx] {
        return None;
    }
    let sum: u16 = month_days[..m_idx].iter().sum();
    Some(sum + day as u16)
}

pub fn format_fm_date_english(day_of_year: u16, year: u16) -> (String, String, u8) {
    let (month, day) = match day_of_year_to_month_day(day_of_year, year) {
        Some(v) => v,
        None => return ("2026-11-07".to_string(), "7 Nov 2026".to_string(), 11),
    };
    let month_names = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    let m_idx = (month as usize - 1).min(11);
    let iso = format!("{:04}-{:02}-{:02}", year, month, day);
    let display = format!("{} {} {}", day, month_names[m_idx], year);
    (iso, display, month)
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoanEndDateOption {
    pub id: String,
    pub label: String,
    pub day_of_year: u16,
    pub year: u16,
    pub iso_date: String,
    pub display_date: String,
}

pub fn compute_loan_end_options(current_day: u16, current_year: u16) -> Vec<LoanEndDateOption> {
    let (month, day) = match day_of_year_to_month_day(current_day, current_year) {
        Some(v) => v,
        None => return Vec::new(),
    };

    let make_opt = |id: &str, title_prefix: &str, year: u16, m: u8, d: u8| -> Option<LoanEndDateOption> {
        let doy = date_to_day_of_year(year, m, d)?;
        let (iso_date, display_date, _) = format_fm_date_english(doy, year);
        Some(LoanEndDateOption {
            id: id.to_string(),
            label: format!("{} ({})", title_prefix, display_date),
            day_of_year: doy,
            year,
            iso_date,
            display_date,
        })
    };

    if month >= 7 || (month == 6 && day == 30) {
        let next_year = current_year + 1;
        [
            make_opt("winter_window", "Next Transfer Window", next_year, 1, 30),
            make_opt("end_of_season", "End of Season", next_year, 6, 30),
        ]
        .into_iter()
        .flatten()
        .collect()
    } else if month == 1 && day < 30 {
        [
            make_opt("winter_window", "Next Transfer Window", current_year, 1, 30),
            make_opt("end_of_season", "End of Season", current_year, 6, 30),
        ]
        .into_iter()
        .flatten()
        .collect()
    } else {
        make_opt("end_of_season", "End of Season", current_year, 6, 30)
            .into_iter()
            .collect()
    }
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

pub fn read_static_live_date(driver: &ProcessHandle, table_base: u64) -> Option<(u16, u16)> {
    let raw = driver.read_u64(table_base.wrapping_add(0x7D8))?;
    if (raw >> 32) != 0 {
        return None;
    }
    let raw_d = (raw & 0xFFFF) as u16;
    let day = raw_d & 0x01FF;
    let year = ((raw >> 16) & 0xFFFF) as u16;
    if raw_d != 0 && (1..=366).contains(&day) && (2023..=2045).contains(&year) {
        Some((day, year))
    } else {
        None
    }
}

pub fn scan_live_date_fast(driver: &ProcessHandle) -> Option<(u16, u16)> {
    let mut addr = 0x70000000u64;
    let end_addr = 0x80000000u64;
    let mut found_dates: std::collections::HashMap<(u16, u16), usize> = std::collections::HashMap::new();

    while addr < end_addr {
        let (base, size, state, protect) = match driver.query_memory_region(addr) {
            Some(v) => v,
            None => {
                addr = match addr.checked_add(0x10000) {
                    Some(next) if next <= end_addr => next,
                    _ => break,
                };
                continue;
            }
        };

        let region_end = base.saturating_add(size as u64).min(end_addr);
        let is_readable = state == 0x1000
            && (protect & 0x100) == 0
            && (protect & 0x01) == 0
            && (protect & 0xEE) != 0;

        if is_readable && region_end > addr {
            let mut cur = addr;
            while cur < region_end {
                let chunk_len = ((region_end - cur) as usize).min(0x100000);
                if let Some(buf) = driver.read_bytes(cur, chunk_len) {
                    for i in (0..buf.len().saturating_sub(3)).step_by(4) {
                        let raw_d = u16::from_le_bytes([buf[i], buf[i + 1]]);
                        let day = raw_d & 0x01FF;
                        let year = u16::from_le_bytes([buf[i + 2], buf[i + 3]]);
                        if raw_d != 0 && (1..=366).contains(&day) && (2023..=2045).contains(&year) {
                            *found_dates.entry((day, year)).or_insert(0) += 1;
                        }
                    }
                } else {
                    let (buf, valid) = driver.read_bytes_resilient(cur, chunk_len);
                    for i in (0..buf.len().saturating_sub(3)).step_by(4) {
                        if valid[i] && valid[i + 3] {
                            let raw_d = u16::from_le_bytes([buf[i], buf[i + 1]]);
                            let day = raw_d & 0x01FF;
                            let year = u16::from_le_bytes([buf[i + 2], buf[i + 3]]);
                            if raw_d != 0 && (1..=366).contains(&day) && (2023..=2045).contains(&year) {
                                *found_dates.entry((day, year)).or_insert(0) += 1;
                            }
                        }
                    }
                }
                cur += chunk_len as u64;
            }
        }

        addr = region_end.max(addr + 0x1000);
    }

    if let Some(((day, year), count)) = found_dates.iter().max_by_key(|&(_, count)| *count) {
        if *count >= 5 {
            return Some((*day, *year));
        }
    }
    None
}

pub fn resolve_live_date(driver: &ProcessHandle, table_base: Option<u64>) -> Option<(u16, u16)> {
    table_base
        .and_then(|tb| read_static_live_date(driver, tb))
        .or_else(|| scan_live_date_fast(driver))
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

    #[test]
    fn test_date_round_trip_leap_and_non_leap() {
        // Non-leap year 2031: 30 Jun = day 181
        let d_non_leap = date_to_day_of_year(2031, 6, 30).unwrap();
        assert_eq!(d_non_leap, 181);
        assert_eq!(day_of_year_to_month_day(181, 2031), Some((6, 30)));

        // Leap year 2032: 30 Jun = day 182
        let d_leap = date_to_day_of_year(2032, 6, 30).unwrap();
        assert_eq!(d_leap, 182);
        assert_eq!(day_of_year_to_month_day(182, 2032), Some((6, 30)));
    }

    #[test]
    fn test_loan_end_options_cutoffs() {
        // 24 Aug 2030 -> winter(2031), eos(2031)
        let d1 = date_to_day_of_year(2030, 8, 24).unwrap();
        let o1 = compute_loan_end_options(d1, 2030);
        assert_eq!(o1.len(), 2);
        assert_eq!(o1[0].id, "winter_window");
        assert_eq!(o1[0].iso_date, "2031-01-30");
        assert_eq!(o1[1].id, "end_of_season");
        assert_eq!(o1[1].iso_date, "2031-06-30");

        // 29 Jan 2031 -> winter(2031), eos(2031)
        let d2 = date_to_day_of_year(2031, 1, 29).unwrap();
        let o2 = compute_loan_end_options(d2, 2031);
        assert_eq!(o2.len(), 2);
        assert_eq!(o2[0].iso_date, "2031-01-30");
        assert_eq!(o2[1].iso_date, "2031-06-30");

        // 30 Jan 2031 -> eos(2031) ONLY
        let d3 = date_to_day_of_year(2031, 1, 30).unwrap();
        let o3 = compute_loan_end_options(d3, 2031);
        assert_eq!(o3.len(), 1);
        assert_eq!(o3[0].id, "end_of_season");
        assert_eq!(o3[0].iso_date, "2031-06-30");

        // 15 Feb 2031 -> eos(2031) ONLY
        let d4 = date_to_day_of_year(2031, 2, 15).unwrap();
        let o4 = compute_loan_end_options(d4, 2031);
        assert_eq!(o4.len(), 1);
        assert_eq!(o4[0].iso_date, "2031-06-30");

        // 29 Jun 2031 -> eos(2031) ONLY
        let d5 = date_to_day_of_year(2031, 6, 29).unwrap();
        let o5 = compute_loan_end_options(d5, 2031);
        assert_eq!(o5.len(), 1);
        assert_eq!(o5[0].iso_date, "2031-06-30");

        // 30 Jun 2031 -> winter(2032), eos(2032)
        let d6 = date_to_day_of_year(2031, 6, 30).unwrap();
        let o6 = compute_loan_end_options(d6, 2031);
        assert_eq!(o6.len(), 2);
        assert_eq!(o6[0].id, "winter_window");
        assert_eq!(o6[0].iso_date, "2032-01-30");
        assert_eq!(o6[1].id, "end_of_season");
        assert_eq!(o6[1].iso_date, "2032-06-30");
    }
}
