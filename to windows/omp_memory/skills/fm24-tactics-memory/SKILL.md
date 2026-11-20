# FM24 Live Tactics & Memory Dump Playbook

## Memory Coordinates & Slot Calibration
- **Pitch Coordinate Mapping**: FM24 memory represents tactical pitch positions on an internal grid (X: 0–20, Y: 0–6). When projecting to a 2D football pitch UI, scale coordinates to percentage bounds (typically X: 10%–90%, Y: 10%–90%). Uncalibrated coordinates will collapse into the top-left corner.
- **Player ID Alignment**: Generated slot IDs (`live-slot-X`) must strictly match `assignedPlayerId` in the tactical squad payload. Discrepancies cause active XI players to appear in the reserves and pitch positions to display empty placeholders.

## Windows Memory Dump Scripting
- Dual-boot workflow:
  1. Transfer project bundle to Windows.
  2. In elevated PowerShell with Bun installed:
     ```powershell
     bun install
     bun run build:electron
     bun scripts/dumpFmMemory.mjs
     ```
  3. Verify output in `fm_memory_dump.json` (`PeopleOffset`, `TeamOffset`) against live save data.
