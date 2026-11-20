import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const docPath = 'D:/FM/mockups/potential_attributes_modal_mockup.figcraft';
const jsonPath = 'D:/FM/mockups/user_latest_changes.json';

// Baca data JSON saat ini
const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

// Helper konversi HEX ke RGBA FigCraft
function parseColor(hex, alpha = 1) {
  const c = hex.replace('#', '');
  const r = parseInt(c.slice(0, 2), 16) / 255;
  const g = parseInt(c.slice(2, 4), 16) / 255;
  const b = parseInt(c.slice(4, 6), 16) / 255;
  return { r, g, b, a: alpha };
}

function solidFill(hex, alpha = 1) {
  return [{
    blend: 'normal',
    color: parseColor(hex, alpha),
    opacity: alpha,
    type: 'solid',
    visible: true,
  }];
}

function solidStroke(hex, alpha = 1) {
  return [{
    blend: 'normal',
    color: parseColor(hex, alpha),
    opacity: alpha,
    type: 'solid',
    visible: true,
  }];
}

let nextId = 5000;
function allocId() {
  return nextId++;
}

// Builder elemen dasar FigCraft
function createRect(parentId, name, x, y, width, height, fillHex, options = {}) {
  const id = allocId();
  const node = {
    id,
    parent: parentId,
    name,
    type: 'rectangle',
    transform: [1, 0, 0, 1, Math.round(x), Math.round(y)],
    width: Math.round(width),
    height: Math.round(height),
    fills: fillHex === 'transparent' ? [] : solidFill(fillHex, options.fillOpacity ?? 1),
    blend: 'normal',
  };
  if (options.strokeHex) {
    node.strokes = solidStroke(options.strokeHex, options.strokeOpacity ?? 1);
    node.stroke_weight = options.strokeWidth || 1;
  }
  if (options.radius !== undefined) {
    node.corner_radius = options.radius;
  }
  data.nodes[id] = node;
  return id;
}

// Circle pin builder (32x32 dengan corner_radius 16)
function createCircle(parentId, name, x, y, diameter, fillHex, options = {}) {
  const id = allocId();
  const node = {
    id,
    parent: parentId,
    name,
    type: 'rectangle',
    transform: [1, 0, 0, 1, Math.round(x), Math.round(y)],
    width: Math.round(diameter),
    height: Math.round(diameter),
    corner_radius: Math.round(diameter / 2),
    fills: fillHex === 'transparent' ? [] : solidFill(fillHex, options.fillOpacity ?? 1),
    blend: 'normal',
  };
  if (options.strokeHex) {
    node.strokes = solidStroke(options.strokeHex, options.strokeOpacity ?? 1);
    node.stroke_weight = options.strokeWidth || 1;
  }
  data.nodes[id] = node;
  return id;
}

function createText(parentId, name, text, x, y, width, height, fontSize, fontColorHex, options = {}) {
  const id = allocId();
  const node = {
    id,
    parent: parentId,
    name: name || text.slice(0, 20),
    type: 'text',
    transform: [1, 0, 0, 1, Math.round(x), Math.round(y)],
    width: Math.round(width),
    height: Math.round(height),
    characters: text,
    fills: solidFill(fontColorHex, options.opacity ?? 1),
    blend: 'normal',
    style: {
      font_family: options.fontFamily || 'Inter',
      font_size: fontSize,
      font_style: options.bold ? 'Bold' : options.semiBold ? 'Semi Bold' : 'Regular',
      decoration: 'none',
      case: 'original',
      letter_spacing: { unit: 'percent', value: 0 },
      line_height: { unit: 'auto' },
    },
  };
  data.nodes[id] = node;
  return id;
}

// Helper kalkulasi Star Rating (1-5 skala bintang, per bintang 20%)
function getStarString(percent) {
  const score = percent / 20;
  const full = Math.floor(score);
  const remainder = score - full;
  const half = (remainder >= 0.25 && remainder < 0.75) ? 1 : (remainder >= 0.75 ? 0 : 0);
  const effectiveFull = remainder >= 0.75 ? full + 1 : full;
  const empty = Math.max(0, 5 - effectiveFull - half);
  return '★'.repeat(effectiveFull) + (half ? '½' : '') + '☆'.repeat(empty);
}

// ==============================================================================
// PALET WARNA RESMI: 60 - 30 - 10 RULE
// ==============================================================================
// 60% Dominan (Latar belakang netral gelap): #0a0f1d, #0d1527
// 30% Sekunder (Permukaan kartu, border, teks netral): #131e33, #1e2c45, #f1f5f9, #94a3b8
// 10% Aksen (Interaktif & Tier Nilai): #10b981 (Emerald), #38bdf8 (Cyan), #f59e0b (Amber)
const THEME = {
  canvasBg: '#0a0f1d',
  modalShell: '#0d1527',
  modalBorder: '#1c283f',
  cardBg: '#111b2e',
  cardBorder: '#1e2d47',
  divider: '#1c2a42',
  rowEven: '#0f182b',
  rowOdd: '#121e33',
  textPrimary: '#f8fafc',
  textSecondary: '#94a3b8',
  textMuted: '#64748b',
  
  // 10% Accent Tokens
  accentEmerald: '#10b981',
  accentEmeraldDark: '#059669',
  accentBlue: '#38bdf8',
  accentAmber: '#f59e0b',
  accentRose: '#f43f5e',
};

// ==============================================================================
// HEADER LENGKAP BAHASA INGGRIS (CLEAN UI, 60-30-10, ZERO EMOJI)
// ==============================================================================
function buildHeader(frameId) {
  const children = [];

  // Header Background Card
  children.push(createRect(frameId, 'Header Container', 0, 0, 846, 126, THEME.modalShell, {
    strokeHex: THEME.modalBorder,
  }));

  // Player Avatar (Emerald initial badge)
  children.push(createRect(frameId, 'Avatar Box', 24, 18, 52, 52, THEME.accentEmeraldDark, { radius: 10 }));
  children.push(createText(frameId, 'Avatar Initials', 'NG', 38, 33, 26, 22, 17, '#ffffff', { bold: true }));

  // Player Name & Primary Identity
  children.push(createText(frameId, 'Player Name', 'Nicolas Gauna', 88, 16, 220, 24, 18, THEME.textPrimary, { bold: true }));
  children.push(createText(frameId, 'Player Nat', 'Argentina (ARG)  ·  Second: Italy (ITA)', 88, 41, 260, 15, 11, THEME.accentBlue));
  children.push(createText(frameId, 'Player Meta', '19 yrs (12/04/2005)  ·  UID: 19273276', 88, 57, 260, 15, 10.5, THEME.textSecondary));

  // Financial & Contract Details (Center Section)
  children.push(createRect(frameId, 'Divider V1', 370, 18, 1, 54, THEME.divider));
  children.push(createText(frameId, 'Club Wage', 'Europa FC  ·  €1,200 / wk', 384, 18, 190, 15, 11, THEME.textPrimary, { bold: true }));
  children.push(createText(frameId, 'Contract', 'Contract Expiry: 30/06/2028 (3 yrs)', 384, 35, 190, 15, 10.5, THEME.textSecondary));
  children.push(createText(frameId, 'Market Value', 'Estimated Value: €1.8M – €2.4M', 384, 52, 190, 15, 10.5, THEME.accentEmerald));

  // Triad Ability Metric Chips (Right Section: CA / PA / RPA)
  // Chip CA
  children.push(createRect(frameId, 'Chip CA', 594, 16, 74, 40, '#0e182a', { strokeHex: '#0284c7', radius: 6 }));
  children.push(createText(frameId, 'CA Label', 'CURRENT', 606, 20, 50, 11, 8.5, THEME.accentBlue, { bold: true }));
  children.push(createText(frameId, 'CA Val', '124', 618, 32, 28, 18, 14, THEME.textPrimary, { bold: true }));

  // Chip PA
  children.push(createRect(frameId, 'Chip PA', 674, 16, 74, 40, '#1c1708', { strokeHex: '#d97706', radius: 6 }));
  children.push(createText(frameId, 'PA Label', 'POTENTIAL', 684, 20, 56, 11, 8.5, THEME.accentAmber, { bold: true }));
  children.push(createText(frameId, 'PA Val', '172', 698, 32, 28, 18, 14, THEME.textPrimary, { bold: true }));

  // Chip RPA (Realistic Potential Ability)
  children.push(createRect(frameId, 'Chip RPA', 754, 16, 74, 40, '#08231a', { strokeHex: '#059669', radius: 6 }));
  children.push(createText(frameId, 'RPA Label', 'REALISTIC', 766, 20, 52, 11, 8.5, THEME.accentEmerald, { bold: true }));
  children.push(createText(frameId, 'RPA Val', '158', 778, 32, 28, 18, 14, THEME.textPrimary, { bold: true }));

  // Mode Switcher Buttons (CA, PA, RPA)
  children.push(createRect(frameId, 'Switcher BG', 594, 62, 234, 26, '#0f172a', { strokeHex: THEME.cardBorder, radius: 6 }));
  
  // Button CA
  children.push(createRect(frameId, 'Btn CA', 596, 64, 72, 22, 'transparent', { radius: 4 }));
  children.push(createText(frameId, 'Btn CA Txt', 'CA View', 612, 69, 44, 13, 9.5, THEME.textSecondary));
  
  // Button PA
  children.push(createRect(frameId, 'Btn PA', 672, 64, 72, 22, 'transparent', { radius: 4 }));
  children.push(createText(frameId, 'Btn PA Txt', 'PA View', 688, 69, 44, 13, 9.5, THEME.textSecondary));
  
  // Button RPA (Active Pill)
  children.push(createRect(frameId, 'Btn RPA Active', 748, 64, 78, 22, THEME.accentEmeraldDark, { radius: 4 }));
  children.push(createText(frameId, 'Btn RPA Txt', 'RPA View', 763, 69, 50, 13, 9.5, '#ffffff', { bold: true }));

  // Context Ribbon Sub-header
  children.push(createRect(frameId, 'Context Ribbon', 0, 94, 846, 32, THEME.cardBg, { strokeHex: THEME.cardBorder }));
  children.push(createText(frameId, 'Ribbon L', 'PROJECTION MODE: Realistic Potential Ability (RPA 158) · Growth Headroom: +34 CA', 24, 102, 480, 15, 10.5, THEME.accentBlue));
  children.push(createText(frameId, 'Ribbon R', 'Ambition: 16/20 · Professionalism: 17/20 · Realization Probability: 86%', 440, 102, 380, 15, 10.5, THEME.accentEmerald));

  return children;
}

// ==============================================================================
// FOOTER TAB NAVIGATION (ATTRIBUTES VS POSITIONAL & ROLES)
// ==============================================================================
function buildFooter(frameId, activeTab = 'attributes') {
  const children = [];
  children.push(createRect(frameId, 'Footer BG', 0, 684, 846, 50, THEME.modalShell, { strokeHex: THEME.modalBorder }));

  // Tab 1: Attributes
  const isAttr = activeTab === 'attributes';
  children.push(createRect(frameId, 'Tab Attr', 24, 692, 170, 34, isAttr ? THEME.accentEmeraldDark : 'transparent', {
    strokeHex: isAttr ? THEME.accentEmerald : THEME.cardBorder,
    radius: 6,
  }));
  children.push(createText(frameId, 'Tab Attr Txt', 'Attributes & Profile', 48, 702, 125, 15, 11, isAttr ? '#ffffff' : THEME.textSecondary, { bold: isAttr }));

  // Tab 2: Positional & Roles
  const isPos = activeTab === 'positional';
  children.push(createRect(frameId, 'Tab Pos', 202, 692, 190, 34, isPos ? THEME.accentEmeraldDark : 'transparent', {
    strokeHex: isPos ? THEME.accentEmerald : THEME.cardBorder,
    radius: 6,
  }));
  children.push(createText(frameId, 'Tab Pos Txt', 'Positions & Roles Lab', 228, 702, 140, 15, 11, isPos ? '#ffffff' : THEME.textSecondary, { bold: isPos }));

  // Footer System Indicator
  children.push(createText(frameId, 'System Note', 'FM24 Live Memory Engine · 64-bit Native · Real-time Positional Calculation', 440, 702, 380, 15, 10, THEME.textMuted));

  return children;
}

// ==============================================================================
// FRAME 1: POLISHED - ATTRIBUTES & PERSONALITY (INSTRUCTION 6 & 7 IMPLEMENTED)
// ==============================================================================
function buildAttributesFrame() {
  const frameId = allocId();
  const frameNode = {
    id: frameId,
    parent: 1,
    name: 'Polished - Attributes & Profile',
    type: 'frame',
    transform: [1, 0, 0, 1, 1196, 780],
    width: 846,
    height: 734,
    clip: true,
    fills: solidFill(THEME.modalShell),
    children: [],
  };
  data.nodes[frameId] = frameNode;

  frameNode.children.push(...buildHeader(frameId));

  // 3 Kolom Simetris (254px per kolom, gap 18px)
  const colW = 254;
  const col1X = 24;
  const col2X = col1X + colW + 18; // 296
  const col3X = col2X + colW + 18; // 568
  const topY = 138;

  // Kolom Headers
  frameNode.children.push(createRect(frameId, 'H Tech', col1X, topY, colW, 26, THEME.cardBg, { strokeHex: THEME.cardBorder, radius: 6 }));
  frameNode.children.push(createText(frameId, 'T Tech', 'TECHNICAL ATTRIBUTES', col1X + 12, topY + 6, 200, 14, 10, THEME.accentBlue, { bold: true }));

  frameNode.children.push(createRect(frameId, 'H Ment', col2X, topY, colW, 26, THEME.cardBg, { strokeHex: THEME.cardBorder, radius: 6 }));
  frameNode.children.push(createText(frameId, 'T Ment', 'MENTAL ATTRIBUTES', col2X + 12, topY + 6, 200, 14, 10, '#c084fc', { bold: true }));

  frameNode.children.push(createRect(frameId, 'H Phys', col3X, topY, colW, 26, THEME.cardBg, { strokeHex: THEME.cardBorder, radius: 6 }));
  frameNode.children.push(createText(frameId, 'T Phys', 'PHYSICAL ATTRIBUTES', col3X + 12, topY + 6, 200, 14, 10, '#f472b6', { bold: true }));

  // Helper Render Atribut (INSTRUCTION 7: Teks value yang diberi warna, bukan background kotak!)
  function renderCleanAttrList(items, startX, startY) {
    items.forEach((item, i) => {
      const y = startY + 30 + i * 22;
      const rowBg = i % 2 === 0 ? THEME.rowEven : THEME.rowOdd;

      // Background netral dan tenang (NO COLOR SLOP)
      frameNode.children.push(createRect(frameId, `Row ${item.name}`, startX, y, colW, 20, rowBg, { radius: 4 }));

      // Nama atribut (clean slate-200)
      frameNode.children.push(createText(frameId, `N ${item.name}`, item.name, startX + 10, y + 4, colW - 80, 13, 10, THEME.textPrimary));

      // Teks Nilai (WARNA PADA TEKS NILAI: 16-20 Emerald, 11-15 Sky Blue, 1-10 Slate)
      const valColor = item.rpa >= 16 ? THEME.accentEmerald : item.rpa >= 11 ? THEME.accentBlue : THEME.textSecondary;
      const deltaColor = item.delta === '=' ? THEME.textMuted : THEME.accentEmerald;

      // Current Value
      frameNode.children.push(createText(frameId, `Cur ${item.name}`, `${item.cur}`, startX + colW - 74, y + 4, 16, 13, 10, THEME.textSecondary));
      // Arrow Divider
      frameNode.children.push(createText(frameId, `Arr ${item.name}`, '→', startX + colW - 56, y + 4, 12, 13, 9, THEME.textMuted));
      // Projected RPA Value (Bold Colored Value)
      frameNode.children.push(createText(frameId, `RPA ${item.name}`, `${item.rpa}`, startX + colW - 42, y + 4, 16, 13, 10, valColor, { bold: true }));
      // Delta tag (+3 / =)
      frameNode.children.push(createText(frameId, `Del ${item.name}`, `(${item.delta})`, startX + colW - 24, y + 4, 22, 13, 8.5, deltaColor));
    });
  }

  // Data Atribut
  const techAttrs = [
    { name: 'Finishing', cur: 13, rpa: 16, delta: '+3' },
    { name: 'First Touch', cur: 12, rpa: 15, delta: '+3' },
    { name: 'Dribbling', cur: 13, rpa: 15, delta: '+2' },
    { name: 'Technique', cur: 12, rpa: 14, delta: '+2' },
    { name: 'Heading', cur: 11, rpa: 13, delta: '+2' },
    { name: 'Passing', cur: 11, rpa: 13, delta: '+2' },
    { name: 'Long Shots', cur: 10, rpa: 12, delta: '+2' },
    { name: 'Penalty Taking', cur: 11, rpa: 12, delta: '+1' },
    { name: 'Corners', cur: 8, rpa: 9, delta: '+1' },
    { name: 'Tackling', cur: 5, rpa: 5, delta: '=' },
    { name: 'Marking', cur: 4, rpa: 4, delta: '=' },
  ];

  const mentalAttrs = [
    { name: 'Composure', cur: 12, rpa: 15, delta: '+3' },
    { name: 'Off The Ball', cur: 13, rpa: 16, delta: '+3' },
    { name: 'Anticipation', cur: 12, rpa: 14, delta: '+2' },
    { name: 'Decisions', cur: 11, rpa: 13, delta: '+2' },
    { name: 'Work Rate', cur: 13, rpa: 15, delta: '+2' },
    { name: 'Vision', cur: 10, rpa: 12, delta: '+2' },
    { name: 'Concentration', cur: 11, rpa: 13, delta: '+2' },
    { name: 'Flair', cur: 12, rpa: 14, delta: '+2' },
    { name: 'Bravery', cur: 11, rpa: 12, delta: '+1' },
    { name: 'Teamwork', cur: 12, rpa: 13, delta: '+1' },
    { name: 'Determination', cur: 16, rpa: 16, delta: '=' },
  ];

  const physAttrs = [
    { name: 'Acceleration', cur: 14, rpa: 16, delta: '+2' },
    { name: 'Pace', cur: 14, rpa: 17, delta: '+3' },
    { name: 'Agility', cur: 13, rpa: 15, delta: '+2' },
    { name: 'Balance', cur: 12, rpa: 14, delta: '+2' },
    { name: 'Stamina', cur: 13, rpa: 15, delta: '+2' },
    { name: 'Strength', cur: 11, rpa: 13, delta: '+2' },
    { name: 'Jumping Reach', cur: 10, rpa: 12, delta: '+2' },
    { name: 'Natural Fitness', cur: 15, rpa: 15, delta: '=' },
  ];

  renderCleanAttrList(techAttrs, col1X, topY);
  renderCleanAttrList(mentalAttrs, col2X, topY);
  renderCleanAttrList(physAttrs, col3X, topY);

  // ==============================================================================
  // INSTRUCTION 6: PROFIL DAN BIOMETRIK DISELIPKAN DIBAWAH ATTRIBUTE FISIK!
  // ==============================================================================
  const bioY = topY + 30 + 8 * 22 + 6; // y = 350
  frameNode.children.push(createRect(frameId, 'Bio Box Col3', col3X, bioY, colW, 68, THEME.cardBg, {
    strokeHex: THEME.cardBorder,
    radius: 6,
  }));
  frameNode.children.push(createText(frameId, 'Bio Title', 'BIOMETRICS & PHYSICAL PROFILE', col3X + 10, bioY + 7, colW - 20, 13, 9, THEME.accentEmerald, { bold: true }));
  frameNode.children.push(createText(frameId, 'Bio HeightWeight', 'Height: 182 cm   ·   Weight: 74 kg', col3X + 10, bioY + 23, colW - 20, 14, 10, THEME.textPrimary));
  frameNode.children.push(createText(frameId, 'Bio Feet', 'Preferred Foot: Left (Strong)  ·  Right (20/20)', col3X + 10, bioY + 38, colW - 20, 14, 9.5, THEME.textSecondary));
  frameNode.children.push(createText(frameId, 'Bio Stamina', 'Stamina Durability: Full 90 Mins Intensity', col3X + 10, bioY + 52, colW - 20, 14, 9.5, THEME.accentBlue));

  // ==============================================================================
  // PANEL ATRIBUT TERSEMBUNYI (HIDDEN & PERSONALITY ATTRIBUTES)
  // ==============================================================================
  const hiddenY = 428;
  frameNode.children.push(createRect(frameId, 'Hidden Container', col1X, hiddenY, 798, 246, THEME.cardBg, {
    strokeHex: THEME.cardBorder,
    radius: 8,
  }));
  frameNode.children.push(createRect(frameId, 'Hidden Header BG', col1X, hiddenY, 798, 28, '#0b1322', {
    strokeHex: THEME.cardBorder,
    radius: 8,
  }));
  frameNode.children.push(createText(frameId, 'Hidden Header Txt', 'HIDDEN ATTRIBUTES & PERSONALITY PROFILE', col1X + 14, hiddenY + 7, 340, 15, 10.5, THEME.accentEmerald, { bold: true }));
  frameNode.children.push(createText(frameId, 'Hidden Sub', 'Direct extraction from fm.exe RAM  ·  Key realization factors for RPA achievement', col1X + 310, hiddenY + 8, 470, 14, 9.5, THEME.textMuted));

  const hiddenItems = [
    { name: 'Ambition', val: 16, desc: 'High  ·  Intense drive to compete at world-class continental level' },
    { name: 'Professionalism', val: 17, desc: 'Very High  ·  Exemplary training discipline and professional dedication' },
    { name: 'Pressure Resistance', val: 14, desc: 'Reliable  ·  Maintains composure in cup finals and derby matches' },
    { name: 'Loyalty', val: 12, desc: 'Moderate  ·  Committed to contract without disruptive transfer demands' },
    { name: 'Consistency', val: 15, desc: 'Consistent  ·  Minimal variance between league matches and training' },
    { name: 'Important Matches', val: 14, desc: 'Big Game Player  ·  Rises to the occasion during decisive fixtures' },
    { name: 'Injury Proneness', val: 5, desc: 'Very Low (5/20)  ·  High physical resilience, robust joint recovery' },
    { name: 'Dirtiness / Sportsmanship', val: 6, desc: 'Clean Conduct (6/20)  ·  Disciplined tackler, rarely concedes cheap fouls' },
  ];

  hiddenItems.forEach((h, i) => {
    const colIndex = i % 2; // 0 = kiri, 1 = kanan
    const rowIndex = Math.floor(i / 2);
    const boxX = col1X + 12 + colIndex * 392;
    const boxY = hiddenY + 36 + rowIndex * 49;

    frameNode.children.push(createRect(frameId, `HCard ${h.name}`, boxX, boxY, 382, 42, THEME.rowEven, {
      strokeHex: THEME.cardBorder,
      radius: 6,
    }));
    frameNode.children.push(createText(frameId, `HN ${h.name}`, h.name, boxX + 12, boxY + 6, 260, 15, 11, THEME.textPrimary, { bold: true }));
    frameNode.children.push(createText(frameId, `HD ${h.name}`, h.desc, boxX + 12, boxY + 23, 310, 14, 9.5, THEME.textSecondary));

    // Value Badge (Nilai teks berwarna sesuai tier, background netral gelap)
    const valColor = h.name.includes('Injury') || h.name.includes('Dirtiness')
      ? (h.val <= 7 ? THEME.accentEmerald : THEME.accentRose)
      : (h.val >= 15 ? THEME.accentEmerald : h.val >= 11 ? THEME.accentBlue : THEME.accentAmber);

    frameNode.children.push(createRect(frameId, `HValBg ${h.name}`, boxX + 338, boxY + 8, 32, 26, '#0a101d', {
      strokeHex: THEME.cardBorder,
      radius: 5,
    }));
    frameNode.children.push(createText(frameId, `HValTxt ${h.name}`, `${h.val}`, boxX + 346, boxY + 12, 18, 16, 12, valColor, { bold: true }));
  });

  frameNode.children.push(...buildFooter(frameId, 'attributes'));

  return frameId;
}

// ==============================================================================
// FRAME 2: POLISHED - POSITIONS & ROLES LAB (INSTRUCTION 4 & 5 IMPLEMENTED)
// ==============================================================================
function buildPositionalFrame() {
  const frameId = allocId();
  const frameNode = {
    id: frameId,
    parent: 1,
    name: 'Polished - Positions & Roles Lab',
    type: 'frame',
    transform: [1, 0, 0, 1, 2083, 780],
    width: 846,
    height: 734,
    clip: true,
    fills: solidFill(THEME.modalShell),
    children: [],
  };
  data.nodes[frameId] = frameNode;

  frameNode.children.push(...buildHeader(frameId));

  const mainTopY = 138;

  // ==========================================
  // INSTRUCTION 4: 2D FOOTBALL PITCH DENGAN CIRCLE PIN & "REC" BADGE
  // ==========================================
  const pitchX = 24;
  const pitchW = 320;
  frameNode.children.push(createRect(frameId, 'Pitch Container', pitchX, mainTopY, pitchW, 536, THEME.cardBg, {
    strokeHex: THEME.cardBorder,
    radius: 8,
  }));
  frameNode.children.push(createRect(frameId, 'Pitch Bar', pitchX, mainTopY, pitchW, 28, '#0b1322', {
    strokeHex: THEME.cardBorder,
    radius: 8,
  }));
  frameNode.children.push(createText(frameId, 'Pitch Title', 'TACTICAL PITCH & FAMILIARITY MAP', pitchX + 12, mainTopY + 7, 290, 14, 10.5, THEME.accentEmerald, { bold: true }));

  // Permukaan Lapangan Sepak Bola
  const fieldY = mainTopY + 36;
  const fieldH = 410;
  frameNode.children.push(createRect(frameId, 'Field Surface', pitchX + 10, fieldY, 300, fieldH, '#071f14', {
    strokeHex: '#105234',
    radius: 8,
  }));

  // Garis Marka Lapangan
  frameNode.children.push(createRect(frameId, 'Halfway Line', pitchX + 10, fieldY + 205, 300, 1, '#133a27'));
  frameNode.children.push(createRect(frameId, 'Center Circle', pitchX + 120, fieldY + 165, 80, 80, 'transparent', {
    strokeHex: '#133a27',
    radius: 40,
  }));
  frameNode.children.push(createRect(frameId, 'Box Top', pitchX + 80, fieldY, 160, 75, 'transparent', {
    strokeHex: '#133a27',
    radius: 4,
  }));
  frameNode.children.push(createRect(frameId, 'Box Bottom', pitchX + 80, fieldY + 335, 160, 75, 'transparent', {
    strokeHex: '#133a27',
    radius: 4,
  }));

  // Helper untuk Posisi Pin di Lapangan:
  // INSTRUCTION 4: Menggunakan CIRCLE (diameter 32px), dan badge "REC" jika posisi direkomendasikan berbasis atribut!
  function renderPitchPin(name, x, y, familiarityColor, isRec = false) {
    // Circle Pin
    frameNode.children.push(createCircle(frameId, `Pin ${name}`, x, y, 32, familiarityColor, {
      strokeHex: '#ffffff',
      strokeWidth: 1.5,
    }));
    // Teks Posisi di dalam lingkaran
    frameNode.children.push(createText(frameId, `PinTxt ${name}`, name, x + (name.length > 2 ? 4 : 8), y + 9, 24, 13, 10, '#ffffff', { bold: true }));

    // INSTRUCTION 4: Badge "REC" untuk posisi rekomendasi atribut!
    if (isRec) {
      frameNode.children.push(createRect(frameId, `RecBadge ${name}`, x + 16, y - 6, 26, 14, THEME.accentAmber, { radius: 3 }));
      frameNode.children.push(createText(frameId, `RecTxt ${name}`, 'REC', x + 18, y - 5, 22, 11, 7.5, '#000000', { bold: true }));
    }
  }

  // 1. STC (Natural - 20) -> Emerald Circle
  renderPitchPin('ST', pitchX + 144, fieldY + 45, THEME.accentEmeraldDark);

  // 2. AML (Accomplished - 17) -> Sky Blue Circle
  renderPitchPin('AML', pitchX + 35, fieldY + 105, '#0284c7');

  // 3. AMC (Competent - 14) -> Slate Circle
  renderPitchPin('AMC', pitchX + 144, fieldY + 125, '#334155');

  // 4. MC (Unmastered, tapi direkomendasikan berbasis Passing & Vision!) -> Badge REC
  renderPitchPin('MC', pitchX + 144, fieldY + 185, '#1e293b', true);

  // 5. DC / BPD (Unmastered, tapi direkomendasikan 90% berbasis atribut fisik & heading!) -> Badge REC
  // SESUAI CONTOH USER DI INSTRUKSI 4 & 5: DC(BPD)=90%!
  renderPitchPin('DC', pitchX + 144, fieldY + 285, '#1e293b', true);

  // Legend di Bagian Bawah Pitch Card
  const legY = fieldY + fieldH + 8;
  frameNode.children.push(createRect(frameId, 'Legend Box', pitchX + 10, legY, 300, 72, THEME.rowEven, {
    strokeHex: THEME.cardBorder,
    radius: 6,
  }));
  frameNode.children.push(createText(frameId, 'Leg Title', 'POSITION FAMILIARITY & REC LEGEND', pitchX + 18, legY + 7, 280, 14, 9, THEME.textPrimary, { bold: true }));
  frameNode.children.push(createText(frameId, 'Leg 1', '● Green: Natural (20)    ● Blue: Accomplished (17)', pitchX + 18, legY + 24, 280, 14, 9.5, THEME.textSecondary));
  frameNode.children.push(createText(frameId, 'Leg 2', '● Slate: Competent (14)   [REC]: Attribute Match Recommendation', pitchX + 18, legY + 39, 280, 14, 9.5, THEME.accentAmber));
  frameNode.children.push(createText(frameId, 'Leg 3', 'High suitability for DC/MC based on physical and distribution stats', pitchX + 18, legY + 54, 280, 14, 9, THEME.textMuted));

  // ==============================================================================
  // BAGIAN KANAN: ROLE SUITABILITY (INSTRUCTION 5: 1-5 BINTANG BERBASIS PERSEN!)
  // ==============================================================================
  const rightX = 360;
  const rightW = 462;

  frameNode.children.push(createRect(frameId, 'Right Container', rightX, mainTopY, rightW, 536, THEME.cardBg, {
    strokeHex: THEME.cardBorder,
    radius: 8,
  }));
  frameNode.children.push(createRect(frameId, 'Right Header BG', rightX, mainTopY, rightW, 28, '#0b1322', {
    strokeHex: THEME.cardBorder,
    radius: 8,
  }));
  frameNode.children.push(createText(frameId, 'Right Header Txt', 'ROLE SUITABILITY & DEVELOPMENT PROJECTION', rightX + 12, mainTopY + 7, 340, 14, 10.5, THEME.accentEmerald, { bold: true }));

  // INSTRUCTION 5:
  // Daftar Peran dengan Bintang (1-5 Star Scale, 20% per star)
  // Termasuk DC(BPD) = 90% (4.5 Stars) sesuai contoh yang diminta user!
  const roleCards = [
    {
      role: 'Ball Playing Defender (Defend)',
      pos: 'DC',
      pct: 90,
      isRec: true,
      desc: 'Top attribute match. Dominant Heading (14), Pace (17), Composure (15), and Passing (13).',
    },
    {
      role: 'Advanced Forward (Attack)',
      pos: 'ST',
      pct: 88,
      isRec: false,
      desc: 'Elite natural role. Lethal combination of Pace (17), Finishing (16), and Off The Ball (16).',
    },
    {
      role: 'Inside Forward (Attack)',
      pos: 'AML',
      pct: 82,
      isRec: false,
      desc: 'Accomplished flank penetrator cutting inside onto his 20/20 right foot.',
    },
    {
      role: 'Box-to-Box Midfielder (Support)',
      pos: 'MC',
      pct: 72,
      isRec: true,
      desc: 'Secondary attribute fit. High work rate and stamina make him an engine in central midfield.',
    },
  ];

  roleCards.forEach((r, idx) => {
    const cardY = mainTopY + 36 + idx * 82;
    const isSpecial = r.isRec;
    const cardBg = isSpecial ? '#0f1f1a' : THEME.rowEven;
    const borderCol = isSpecial ? THEME.accentEmeraldDark : THEME.cardBorder;

    frameNode.children.push(createRect(frameId, `RCard ${r.role}`, rightX + 12, cardY, rightW - 24, 76, cardBg, {
      strokeHex: borderCol,
      radius: 6,
    }));

    // Header Role + Posisi
    const recTag = r.isRec ? '  [REC]' : '';
    frameNode.children.push(createText(frameId, `RTitle ${r.role}`, `${r.role} · ${r.pos}${recTag}`, rightX + 22, cardY + 7, 300, 16, 11.5, THEME.textPrimary, { bold: true }));
    frameNode.children.push(createText(frameId, `RDesc ${r.role}`, r.desc, rightX + 22, cardY + 26, 410, 14, 9.5, THEME.textSecondary));

    // INSTRUCTION 5: Bintang & Persen Recomended
    // Komponen Bintang Emas Berdasarkan Persen
    const starString = getStarString(r.pct);
    frameNode.children.push(createRect(frameId, `StarBox ${r.role}`, rightX + 22, cardY + 46, 140, 22, '#0a101d', {
      strokeHex: THEME.cardBorder,
      radius: 4,
    }));
    frameNode.children.push(createText(frameId, `StarTxt ${r.role}`, starString, rightX + 28, cardY + 50, 128, 14, 10, THEME.accentAmber, { bold: true }));

    // Triad Projection Breakdown (CA ➔ PA ➔ RPA)
    const caVal = Math.round(r.pct * 0.81);
    const paVal = Math.min(99, Math.round(r.pct * 1.08));
    frameNode.children.push(createText(frameId, `CA ${r.role}`, `CA: ${caVal}%`, rightX + 175, cardY + 50, 55, 14, 9.5, THEME.accentBlue));
    frameNode.children.push(createText(frameId, `PA ${r.role}`, `PA: ${paVal}%`, rightX + 240, cardY + 50, 55, 14, 9.5, THEME.accentAmber));
    frameNode.children.push(createText(frameId, `RPA ${r.role}`, `RPA: ${r.pct}%`, rightX + 305, cardY + 50, 65, 14, 9.5, THEME.accentEmerald, { bold: true }));
  });

  // ==============================================================================
  // COACH & SENIOR SCOUT ASSESSMENT (CLEAN UI, NO EMOJI)
  // ==============================================================================
  const scoutY = mainTopY + 372;
  frameNode.children.push(createRect(frameId, 'Scout Box', rightX + 12, scoutY, rightW - 24, 140, THEME.rowEven, {
    strokeHex: THEME.cardBorder,
    radius: 6,
  }));

  frameNode.children.push(createText(frameId, 'Scout Title', 'COACH & SCOUT DEVELOPMENT RECOMMENDATION', rightX + 24, scoutY + 10, 410, 15, 10.5, THEME.textPrimary, { bold: true }));
  
  const line1 = '1. Primary Position: Focus on Advanced Forward (ST). His physical ceiling (Pace 17, Acceleration 16) and composure guarantee world-class goal return.';
  const line2 = '2. Alternative Role: Surprisingly high 90% suitability for Ball Playing Defender (DC) due to dominant aerial prowess and clean distribution.';
  const line3 = '3. Training Plan: Retain ST focus while enrolling in "Attacking Transitions". High Ambition (16) and Professionalism (17) ensure rapid attribute growth.';

  frameNode.children.push(createText(frameId, 'Scout L1', line1, rightX + 24, scoutY + 30, 410, 30, 9.5, THEME.textSecondary));
  frameNode.children.push(createText(frameId, 'Scout L2', line2, rightX + 24, scoutY + 64, 410, 30, 9.5, THEME.accentAmber));
  frameNode.children.push(createText(frameId, 'Scout L3', line3, rightX + 24, scoutY + 98, 410, 30, 9.5, THEME.accentEmerald));

  frameNode.children.push(...buildFooter(frameId, 'positional'));

  return frameId;
}

// ==============================================================================
// EKSEKUSI & SINKRONISASI
// ==============================================================================
console.log('Rebuilding FigCraft Mockup with Senior UI/UX & 60-30-10 principles...');

// Pertahankan HANYA frame draft user (239 & 301)
data.nodes[1].children = data.nodes[1].children.filter(id => id === 239 || id === 301);

// Hapus node lama yang tidak terpakai
for (const id of Object.keys(data.nodes)) {
  const nid = Number(id);
  if (nid >= 3000) {
    delete data.nodes[id];
  }
}

// Bangun 2 frame baru
const id1 = buildAttributesFrame();
const id2 = buildPositionalFrame();

data.nodes[1].children.push(id1, id2);
data.next_id = nextId + 100;

console.log(`Added Polished Frame 1 (ID ${id1}): "Polished - Attributes & Profile"`);
console.log(`Added Polished Frame 2 (ID ${id2}): "Polished - Positions & Roles Lab"`);

// Tulis ke JSON
fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2), 'utf8');

// Convert ke .figcraft
execSync(`"C:\\Users\\ASUS\\AppData\\Local\\Programs\\FigCraft\\figcraft-cli.exe" convert "${jsonPath}" "${docPath}"`);
console.log('✅ Successfully converted to native .figcraft document!');

// Export PNG & SVG ke folder polished_preview
const exportDir = 'D:/FM/mockups/polished_preview';
if (!fs.existsSync(exportDir)) fs.mkdirSync(exportDir, { recursive: true });

execSync(`"C:\\Users\\ASUS\\AppData\\Local\\Programs\\FigCraft\\figcraft-cli.exe" export --out "${exportDir}" --format svg "${docPath}"`);
execSync(`"C:\\Users\\ASUS\\AppData\\Local\\Programs\\FigCraft\\figcraft-cli.exe" export --out "${exportDir}" --format png --scale 2 "${docPath}"`);

console.log('✅ Exported high-res PNG and SVG files to:', exportDir);
