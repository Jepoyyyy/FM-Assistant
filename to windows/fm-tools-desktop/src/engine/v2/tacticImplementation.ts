import { TacticSlot, TeamInstructions, Player, Position, Duty } from '../../types';
import {
  PlayerV2,
  TacticImplementationPreview,
  TacticalMovementVector,
  TacticalMovementType,
  TacticalKeyPosition,
  AttackInceptionScheme,
  DefensiveScheme,
} from './types';
import { derive4PhaseShape } from './phaseShape';
import { getRoleDutyProfile } from './roleDutyProfiles';

function determineMovementType(pos: Position, roleId: string, duty: Duty): TacticalMovementType {
  if (pos === 'DR' || pos === 'DL') {
    if (roleId === 'ifb') return 'tuck_inside';
    if (roleId === 'iwb') return 'invert_central';
    if (duty === 'Attack') return 'overlap_flank';
    if (duty === 'Support') return 'step_up';
    return 'hold_anchor';
  }
  if (pos === 'WBR' || pos === 'WBL') {
    if (duty === 'Attack') return 'overlap_flank';
    return 'step_up';
  }
  if (pos === 'DM') {
    if (roleId === 'half_back') return 'drop_deep';
    if (roleId === 'segundo_volante' && duty === 'Attack') return 'box_arrival';
    if (duty === 'Defend') return 'hold_anchor';
    return 'step_up';
  }
  if (pos === 'MC') {
    if (roleId === 'mezzala') return 'underlap_halfspace';
    if (duty === 'Attack') return 'box_arrival';
    if (duty === 'Defend') return 'hold_anchor';
    return 'step_up';
  }
  if (pos === 'AMC') {
    if (roleId === 'shadow_striker') return 'box_arrival';
    return 'step_up';
  }
  if (pos === 'AML' || pos === 'AMR') {
    if (roleId === 'inside_forward' || roleId === 'inverted_winger') return 'underlap_halfspace';
    return 'stay_wide';
  }
  if (pos === 'STC') {
    if (roleId === 'dlf' || roleId === 'false_nine') return 'drop_deep';
    return 'box_arrival';
  }
  if (pos === 'DC') {
    if (duty === 'Stopper') return 'step_up';
    return 'hold_anchor';
  }
  return 'hold_anchor';
}

function getInPossessionDescription(roleName: string, movementType: TacticalMovementType): string {
  switch (movementType) {
    case 'tuck_inside':
      return `${roleName} bergeser ke dalam merapatkan diri membentuk 3 bek sejajar saat menyerang.`;
    case 'invert_central':
      return `${roleName} bergerak masuk ke lini tengah membentuk pivot ganda saat tim menguasai bola.`;
    case 'overlap_flank':
      return `${roleName} melakukan overlap agresif di sisi sayap hingga sepertiga akhir lawan.`;
    case 'underlap_halfspace':
      return `${roleName} menusuk ke ruang half-space atau kotak penalti lawan membuka jalur operan.`;
    case 'box_arrival':
      return `${roleName} tiba di dalam kotak penalti sebagai target penyelesaian serangan.`;
    case 'drop_deep':
      return `${roleName} turun menjemput bola untuk menghubungkan sirkulasi lini pertama dan kedua.`;
    case 'hold_anchor':
      return `${roleName} disiplin menahan posisi sebagai pondasi sirkulasi dan pelindung transisi.`;
    case 'step_up':
      return `${roleName} mendorong garis permainan maju mendukung progresi serangan.`;
    case 'stay_wide':
      return `${roleName} menahan lebar lapangan di dekat garis tepi menarik bek lawan melebar.`;
  }
}

function getOutOfPossessionDescription(roleName: string, pos: Position, duty: Duty): string {
  if (pos === 'GK') return `${roleName} menjaga garis gawang dan mengantisipasi ruang di belakang bek.`;
  if (pos === 'DC') return `${roleName} mengawal jantung kotak penalti dan memenangkan duel bola udara.`;
  if (['DR', 'DL', 'WBR', 'WBL'].includes(pos)) return `${roleName} menutup koridor tepi dan melindungi ruang di sisi bek tengah.`;
  if (pos === 'DM') return `${roleName} menyaring bola dan memotong jalur umpan lawan di depan kotak penalti.`;
  if (pos === 'MC') return `${roleName} menjaga kerapatan lini tengah dan melakukan pressing pada pembawa bola.`;
  if (['AMC', 'AML', 'AMR'].includes(pos)) {
    if (duty === 'Attack') return `${roleName} bersiap melancarkan serangan balik saat bola berhasil direbut kembali.`;
    return `${roleName} turun membantu menutup jalur sayap dan half-space lawan.`;
  }
  return `${roleName} menjadi lini pertama pressing mengganggu build-up bek lawan.`;
}

/**
 * Autonomously inspects the formation, 85 role definitions, and team instructions
 * to describe in-possession/out-of-possession shifts, attack origins, defensive schemes,
 * and key tactical positions.
 */
export function analyzeTacticImplementation(
  slots: TacticSlot[],
  instructions: TeamInstructions,
  players?: Record<string, PlayerV2 | Player>
): TacticImplementationPreview {
  const phaseShape = derive4PhaseShape(slots, instructions);
  const bySlot = Object.fromEntries(phaseShape.playerCoords.map(p => [p.slotId, p]));

  // 1. Movement Vectors
  const movementVectors: TacticalMovementVector[] = slots.map(slot => {
    const coords = bySlot[slot.slotId];
    const profile = getRoleDutyProfile(slot.roleId, slot.duty);
    const roleName = profile?.roleName || slot.roleId.toUpperCase();
    const movementType = determineMovementType(slot.position, slot.roleId, slot.duty);
    const assignedPlayer = slot.assignedPlayerId && players ? players[slot.assignedPlayerId] : undefined;

    return {
      slotId: slot.slotId,
      position: slot.position,
      roleName,
      duty: slot.duty,
      playerName: assignedPlayer?.name,
      baseCoord: coords?.base || { x: slot.x, y: slot.y },
      inPossessionCoord: coords?.inPossession || { x: slot.x, y: slot.y },
      outOfPossessionCoord: coords?.settledDefence || { x: slot.x, y: slot.y },
      inPossessionRoleDescription: getInPossessionDescription(roleName, movementType),
      outOfPossessionRoleDescription: getOutOfPossessionDescription(roleName, slot.position, slot.duty),
      movementType,
    };
  });

  // 2. Attack Inception Scheme
  const gk = slots.find(s => s.position === 'GK');
  const bpds = slots.filter(s => s.roleId === 'bpd');
  const dms = slots.filter(s => s.position === 'DM');
  const ifbs = slots.filter(s => s.roleId === 'ifb');
  const playmakers = slots.filter(s => ['dlp_dm', 'dlp_cm', 'ap', 'ap_amc', 'regista', 'roaming_playmaker'].includes(s.roleId));

  let buildUpOrigin = 'Sirkulasi lini pertama dimulai dari penjaga gawang mengalir ke dua bek tengah.';
  if (gk?.roleId === 'sk' && bpds.length > 0) {
    buildUpOrigin = 'Sweeper Keeper mendorong sirkulasi langsung melalui Ball-Playing Defender yang aktif membelah garis pertama lawan.';
  } else if (ifbs.length > 0) {
    buildUpOrigin = 'Inverted Full-Back merapat membentuk 3 bek sejajar, mengontrol tempo build-up dengan keunggulan numerik lini pertama.';
  } else if (playmakers.some(p => p.position === 'DM')) {
    buildUpOrigin = 'Gelandang jangkar Deep-Lying Playmaker menjemput bola di antara bek tengah sebagai poros utama sirkulasi awal.';
  }

  // Flank percentages calculation
  const leftAttackPower = slots
    .filter(s => (s.position === 'DL' || s.position === 'WBL' || s.position === 'AML') && (s.duty === 'Attack' || s.duty === 'Support'))
    .reduce((sum, s) => sum + (s.duty === 'Attack' ? 3 : 2), 0);

  const rightAttackPower = slots
    .filter(s => (s.position === 'DR' || s.position === 'WBR' || s.position === 'AMR') && (s.duty === 'Attack' || s.duty === 'Support'))
    .reduce((sum, s) => sum + (s.duty === 'Attack' ? 3 : 2), 0);

  const centralAttackPower = slots
    .filter(s => (s.position === 'DM' || s.position === 'MC' || s.position === 'AMC' || s.position === 'STC') && (s.duty === 'Attack' || s.duty === 'Support'))
    .reduce((sum, s) => sum + (s.duty === 'Attack' ? 3 : 2), 0);

  const totalPower = Math.max(1, leftAttackPower + rightAttackPower + centralAttackPower);
  const leftPct = Math.round((leftAttackPower / totalPower) * 100);
  const rightPct = Math.round((rightAttackPower / totalPower) * 100);
  const centralPct = 100 - leftPct - rightPct;

  let primaryCorridor: AttackInceptionScheme['primaryCorridor'] = 'balanced';
  if (leftPct >= centralPct + 8 && leftPct >= rightPct + 8) primaryCorridor = 'left_flank';
  else if (rightPct >= centralPct + 8 && rightPct >= leftPct + 8) primaryCorridor = 'right_flank';
  else if (centralPct >= leftPct + 8 && centralPct >= rightPct + 8) primaryCorridor = 'central';

  let progressionMethod = 'Kombinasi umpan pendek dan kontrol penguasaan bola terencana di lini tengah.';
  if (instructions.passingDirectness === 'direct' || instructions.passingDirectness === 'slightly_more_direct') {
    progressionMethod = 'Umpan-umpan vertikal direct melompati lini tengah langsung menuju pelari cepat di sepertiga akhir.';
  } else if (slots.some(s => s.roleId === 'mezzala' || s.roleId === 'segundo_volante')) {
    progressionMethod = 'Penetrasi dinamis lewat half-space dengan overlap atau underlap yang memecah konsentrasi bek lawan.';
  }

  let chanceCreationBlueprint = 'Overload pemain di kotak penalti didukung umpan silang dan cutback dari koridor sayap.';
  if (slots.some(s => s.roleId === 'inside_forward' && s.duty === 'Attack')) {
    chanceCreationBlueprint = 'Inside forward memotong ke dalam untuk menembak langsung atau mengalirkan umpan kunci ke striker.';
  } else if (slots.some(s => s.roleId === 'ap' || s.roleId === 'ap_amc')) {
    chanceCreationBlueprint = 'Playmaker sentral membelah pertahanan lawan lewat through-ball presisi menuju pelari lini serang.';
  }

  const directnessLevel: AttackInceptionScheme['directnessLevel'] =
    instructions.passingDirectness === 'shorter' || instructions.passingDirectness === 'slightly_shorter'
      ? 'short_patient'
      : instructions.passingDirectness === 'direct' || instructions.passingDirectness === 'slightly_more_direct'
      ? 'direct_vertical'
      : 'balanced';
  const attackScheme: AttackInceptionScheme = {
    buildUpOrigin,
    primaryCorridor,
    flankFocusPercentages: { left: leftPct, central: centralPct, right: rightPct },
    progressionMethod,
    chanceCreationBlueprint,
    directnessLevel,
  };

  // 3. Defensive Scheme
  let blockType: DefensiveScheme['blockType'] = 'mid_block';
  if (instructions.lineOfEngagement === 'high_press') {
    blockType = 'high_press';
  } else if (instructions.lineOfEngagement === 'low_block') {
    blockType = 'low_block';
  }
  const firstPressingLine =
    blockType === 'high_press'
      ? 'Penyerang dan gelandang serang menekan agresif sejak sepertiga akhir lawan untuk memaksa turnover cepat.'
      : blockType === 'low_block'
      ? 'Lini depan turun merapat menolak ruang, membiarkan lawan menguasai bola di wilayah mereka sendiri.'
      : 'Blok tengah yang disiplin menekan saat bola memasuki garis tengah lapangan.';

  const midfieldScreening =
    dms.length >= 2 || (dms.length === 1 && dms[0].duty === 'Defend')
      ? 'Penyaring gelandang bertahan (DM) mengunci zona di depan bek tengah dan menghentikan second ball.'
      : 'Gelandang tengah bertindak dinamis menyaring serangan lawan secara kolektif zonal.';

  const defensiveScheme: DefensiveScheme = {
    blockType,
    shapeLabel: `${phaseShape.settledDefenceShape} ${blockType === 'high_press' ? 'High Press' : blockType === 'low_block' ? 'Low-Block' : 'Mid-Block'}`,
    firstPressingLine,
    midfieldScreening,
    restDefenceStructure: `${phaseShape.restDefenceShape} Rest Defence (${phaseShape.restDefenceCount} pemain siap meredam transisi)`,
    defensiveWidth: 'compact',
  };

  // 4. Key Positions & Tactical Focal Points
  const keyPositions: TacticalKeyPosition[] = [];

  // A. Primary Playmaker
  const pmSlot = slots.find(s => ['dlp_dm', 'dlp_cm', 'regista', 'roaming_playmaker', 'ap_amc', 'ap'].includes(s.roleId));
  if (pmSlot) {
    const profile = getRoleDutyProfile(pmSlot.roleId, pmSlot.duty);
    const assigned = pmSlot.assignedPlayerId && players ? players[pmSlot.assignedPlayerId] : undefined;
    keyPositions.push({
      slotId: pmSlot.slotId,
      position: pmSlot.position,
      roleName: profile?.roleName || pmSlot.roleId.toUpperCase(),
      duty: pmSlot.duty,
      playerName: assigned?.name,
      category: 'primary_playmaker',
      label: 'Poros Pengatur Serangan (Metronome / Playmaker)',
      operationalSignificance: 'Menjadi titik tumpu sirkulasi dan distributor utama yang mendikte tempo serta arah bola ke sepertiga akhir.',
      criticalityScore: 92,
      systemRiskIfNeutralized: 'Jika pemain ini ditekan ketat (man-marked), sirkulasi tim akan melambat dan mudah terisolasi di lini belakang.',
    });
  }

  // B. Attacking Focal Point
  const atkSlot = slots.find(s => (s.position === 'STC' && s.duty === 'Attack') || (s.roleId === 'inside_forward' && s.duty === 'Attack'));
  if (atkSlot) {
    const profile = getRoleDutyProfile(atkSlot.roleId, atkSlot.duty);
    const assigned = atkSlot.assignedPlayerId && players ? players[atkSlot.assignedPlayerId] : undefined;
    keyPositions.push({
      slotId: atkSlot.slotId,
      position: atkSlot.position,
      roleName: profile?.roleName || atkSlot.roleId.toUpperCase(),
      duty: atkSlot.duty,
      playerName: assigned?.name,
      category: 'attacking_focal_point',
      label: 'Target Penetrasi & Eksekutor Utama (Primary Finisher)',
      operationalSignificance: 'Pemain dengan ancaman penetrasi tertinggi yang bertugas menuntaskan peluang di dalam kotak penalti.',
      criticalityScore: 86,
      systemRiskIfNeutralized: 'Tim akan kesulitan mengonversi dominasi bola menjadi gol bersih jika pergerakannya dimatikan oleh bek tengah lawan.',
    });
  }

  // C. Defensive Anchor
  const defAnchorSlot = slots.find(s => (s.position === 'DM' && s.duty === 'Defend') || (s.position === 'DC' && s.roleId === 'bpd') || s.roleId === 'ifb');
  if (defAnchorSlot && !keyPositions.some(k => k.slotId === defAnchorSlot.slotId)) {
    const profile = getRoleDutyProfile(defAnchorSlot.roleId, defAnchorSlot.duty);
    const assigned = defAnchorSlot.assignedPlayerId && players ? players[defAnchorSlot.assignedPlayerId] : undefined;
    keyPositions.push({
      slotId: defAnchorSlot.slotId,
      position: defAnchorSlot.position,
      roleName: profile?.roleName || defAnchorSlot.roleId.toUpperCase(),
      duty: defAnchorSlot.duty,
      playerName: assigned?.name,
      category: 'defensive_anchor',
      label: 'Jangkar Pelindung Struktur & Rest Defence',
      operationalSignificance: 'Pondasi utama yang tidak ikut naik menyerang, menjaga keseimbangan garis belakang saat tim kehilangan bola.',
      criticalityScore: 84,
      systemRiskIfNeutralized: 'Kehilangan fokus atau pelanggaran di posisi ini akan langsung membuka serangan balik bebas bagi lawan ke jantung pertahanan.',
    });
  }

  // D. Flank Dynamo (if present)
  const flankSlot = slots.find(s => ['DL', 'DR', 'WBL', 'WBR'].includes(s.position) && s.duty === 'Attack');
  if (flankSlot && !keyPositions.some(k => k.slotId === flankSlot.slotId)) {
    const profile = getRoleDutyProfile(flankSlot.roleId, flankSlot.duty);
    const assigned = flankSlot.assignedPlayerId && players ? players[flankSlot.assignedPlayerId] : undefined;
    keyPositions.push({
      slotId: flankSlot.slotId,
      position: flankSlot.position,
      roleName: profile?.roleName || flankSlot.roleId.toUpperCase(),
      duty: flankSlot.duty,
      playerName: assigned?.name,
      category: 'flank_dynamo',
      label: 'Injektor Lebar & Overload Sayap (Flank Dynamo)',
      operationalSignificance: 'Menyediakan lebar lapangan dan umpan silang akurat yang memaksa blok pertahanan lawan meregang.',
      criticalityScore: 78,
      systemRiskIfNeutralized: 'Ruang di belakang pemain ini rentan dieksploitasi serangan kilat jika transisi terlambat menutup.',
    });
  }

  const summaryNarrative = `Saat menguasai bola, struktur bertransformasi menjadi bentuk ${phaseShape.inPossessionShape} dengan fokus serangan di koridor ${primaryCorridor === 'left_flank' ? 'sayap kiri' : primaryCorridor === 'right_flank' ? 'sayap kanan' : primaryCorridor === 'central' ? 'sentral' : 'berimbang'}. Saat tanpa bola, tim kembali merapat ke dalam blok ${phaseShape.settledDefenceShape} (${defensiveScheme.blockType}).`;

  return {
    formationName: phaseShape.baseShape,
    inPossessionShape: phaseShape.inPossessionShape,
    outOfPossessionShape: phaseShape.settledDefenceShape,
    movementVectors,
    attackScheme,
    defensiveScheme,
    keyPositions,
    summaryNarrative,
  };
}
