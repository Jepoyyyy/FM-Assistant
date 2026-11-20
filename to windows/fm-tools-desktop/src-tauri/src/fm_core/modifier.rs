use super::driver::ProcessHandle;
use super::types::{ModifierResult, ModifyFinancesPayload, ModifyPlayerPayload};

pub fn modify_player_data(
    driver: &ProcessHandle,
    player_data_base: u64,
    payload: &ModifyPlayerPayload,
) -> Result<ModifierResult, String> {
    if player_data_base < 0x10000 || player_data_base > 0x7FFFFFFFFFFF {
        return Err("Invalid player memory base address".to_string());
    }

    let mut patch_count = 0;

    // Condition 100% (raw = 10000 at +0x1F8)
    if payload.set_condition_100 {
        let cond_bytes = 10000u16.to_le_bytes();
        driver.write_bytes_protected(player_data_base + 0x1F8, &cond_bytes)?;
        patch_count += 1;
    }

    // Sharpness 100% (raw = 10000 at +0x1F4)
    if payload.set_sharpness_100 {
        let sharp_bytes = 10000u16.to_le_bytes();
        driver.write_bytes_protected(player_data_base + 0x1F4, &sharp_bytes)?;
        patch_count += 1;
    }

    // CA Override (at +0x200)
    if let Some(ca) = payload.ca_override {
        if ca > 200 {
            return Err("CA cannot exceed 200".to_string());
        }
        let ca_bytes = (ca as u16).to_le_bytes();
        driver.write_bytes_protected(player_data_base + 0x200, &ca_bytes)?;
        patch_count += 1;
    }

    // PA Override (at +0x202)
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
    if finance_base < 0x10000 || finance_base > 0x7FFFFFFFFFFF {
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
