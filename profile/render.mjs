import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAvatarDataUri, buildAvatarGrid } from './lib/avatar.mjs';
import { renderIconSvg } from './lib/icons.mjs';
import { buildPixelNameGrid, mulberry32 } from './lib/pixel-font.mjs';
import {
  FontEmbedder,
  buildAvatarShades,
  collectSvgText,
  computeStreaks,
  escapeXml,
  formatShortDate,
  getSampleGitHubData,
  mixHex,
  renderSampleBadge,
  shortHash,
  wrapCardSvg
} from './lib/svg.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const GITHUB_DATA_PATH = path.join(__dirname, 'data', 'github.json');
const CARDS_DIR = path.join(__dirname, 'cards');
const FONTS_DIR = path.join(__dirname, 'fonts');
const README_PATH = path.join(ROOT, 'README.md');

function wrapTextLines(text, maxCharsPerLine, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    const usedWords = lines.join(' ').split(/\s+/).filter(Boolean).length;
    const remaining = words.slice(usedWords).join(' ');
    if (remaining.length > maxCharsPerLine) {
      lines.push(remaining.slice(0, maxCharsPerLine - 1).trimEnd() + '…');
    } else {
      lines.push(remaining);
    }
  }
  return lines;
}

function truncateText(text, maxLen) {
  const s = String(text || '');
  return s.length > maxLen ? s.slice(0, maxLen - 1).trimEnd() + '…' : s;
}

const COMMON_KEYFRAMES = `
@keyframes popIn {
  0% { opacity: 0; transform: scale(0.25); }
  4% { opacity: 1; transform: scale(1.06); }
  6% { opacity: 1; transform: scale(1); }
  82% { opacity: 1; transform: scale(1); }
  88% { opacity: 0; transform: scale(0.25); }
  100% { opacity: 0; transform: scale(0.25); }
}
@keyframes fadeSlide {
  0% { opacity: 0; transform: translateY(6px); }
  5% { opacity: 1; transform: translateY(0); }
  82% { opacity: 1; transform: translateY(0); }
  88% { opacity: 0; transform: translateY(4px); }
  100% { opacity: 0; transform: translateY(4px); }
}
`;

// 1. HEADER CARD (1280x420)
function renderHeaderCard(config, avatarAsset, theme, mode) {
  const width = 1280;
  const height = 420;
  let avatarSvg = '';

  if (avatarAsset.style === 'photo') {
    const corners = [
      [34, 31, theme.squares[4], '0.15'],
      [380, 31, theme.squares[3], '0.30'],
      [34, 377, theme.squares[2], '0.45'],
      [380, 377, theme.squares[4], '0.60']
    ];
    const cornerDots = corners
      .map(
        ([cx, cy, fill, d]) =>
          `<rect class="sq av-sq" x="${cx}" y="${cy}" width="12" height="12" rx="3" fill="${fill}" style="animation-delay:${d}s" />`
      )
      .join('');

    avatarSvg = `
      <defs>
        <clipPath id="avatar-clip-${mode}">
          <rect x="28" y="25" width="370" height="370" rx="10" />
        </clipPath>
      </defs>
      <g class="sq av-photo" style="animation-delay:0.1s">
        <image x="28" y="25" width="370" height="370" preserveAspectRatio="xMidYMid meet" clip-path="url(#avatar-clip-${mode})" xlink:href="${avatarAsset.dataUri}" href="${avatarAsset.dataUri}" />
      </g>
      ${cornerDots}
    `;
  } else {
    const shades = buildAvatarShades(theme, mode);
    const avPitch = 9;
    const avSize = 7.5;
    const avStartX = 34;
    const avStartY = 31;

    for (let r = 0; r < 40; r++) {
      for (let c = 0; c < 40; c++) {
        const level = avatarAsset.grid[r][c];
        const fill = shades[level];
        const x = (avStartX + c * avPitch).toFixed(1);
        const y = (avStartY + r * avPitch).toFixed(1);
        const delay = ((r + c) * 0.014).toFixed(3);
        avatarSvg += `<rect class="sq av-sq" x="${x}" y="${y}" width="${avSize}" height="${avSize}" rx="1.8" fill="${fill}" style="animation-delay:${delay}s" />`;
      }
    }
  }

  // Right: 5x7 pixel font on contribution-style square grid
  const { grid: nameGrid, rows, cols } = buildPixelNameGrid(config.shortName, 36, 11);
  const gridAreaW = 790;
  const pitch = Math.floor(gridAreaW / cols);
  const sqSize = pitch - 4;
  const gridW = cols * pitch - 4;
  const gridStartX = 434 + Math.floor((gridAreaW - gridW) / 2);
  const gridStartY = 42;

  const rng = mulberry32(4207376);
  const letterFill = mode === 'light' ? theme.squares[4] : theme.squares[4];
  const sweepFill = mode === 'light' ? '#E5FFE9' : '#FFFFFF';
  const randPalette = [theme.squares[1], theme.squares[2], theme.squares[3]];

  let nameGridSvg = '';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = gridStartX + c * pitch;
      const y = gridStartY + r * pitch;
      const colDelay = (c * 0.032).toFixed(3);

      // Quiet base square
      nameGridSvg += `<rect x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="3" fill="${theme.squares[0]}" />`;

      // Initial random contribution graph dot (dims out as name appears)
      if (rng() < 0.44) {
        const randColor = randPalette[Math.floor(rng() * randPalette.length)];
        nameGridSvg += `<rect class="sq name-rand" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="3" fill="${randColor}" style="animation-delay:${colDelay}s" />`;
      }

      // Lit name square + soft light sweep
      if (nameGrid[r][c]) {
        nameGridSvg += `<rect class="sq name-lit" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="3" fill="${letterFill}" style="animation-delay:${colDelay}s" />`;
        nameGridSvg += `<rect class="sq name-sweep" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="3" fill="${sweepFill}" style="animation-delay:${colDelay}s" />`;
      }
    }
  }

  // Role & location underneath
  const metaX = gridStartX;
  const roleY = 326;
  const locY = 368;
  const roleText = truncateText(config.role, 54);
  const locationText = config.location || '';
  const handleText = `@${config.username}`;

  const bodySvg = `
    <rect x="26" y="23" width="374" height="374" rx="10" fill="${theme.card}" stroke="${theme.border}" stroke-width="1" />
    ${avatarSvg}
    ${nameGridSvg}
    <g class="meta-block" style="animation-delay:1.15s">
      <text x="${metaX}" y="${roleY}" font-size="22" font-weight="700" fill="${theme.text}">${escapeXml(roleText)}</text>
      <rect x="${metaX}" y="${locY - 13}" width="12" height="12" rx="3" fill="${theme.squares[3]}" />
      <text x="${metaX + 22}" y="${locY - 2}" font-size="16" font-weight="400" fill="${theme.secondary}">${escapeXml(locationText)}</text>
      <rect x="${metaX + 240}" y="${locY - 13}" width="12" height="12" rx="3" fill="${theme.squares[2]}" />
      <text x="${metaX + 262}" y="${locY - 2}" font-size="16" font-weight="400" fill="${theme.secondary}">${escapeXml(handleText)}</text>
    </g>
  `;

  const animationCss = `
    ${COMMON_KEYFRAMES}
    .av-sq, .av-photo {
      opacity: 1;
      transform: scale(1);
      animation: popIn 12s ease-out infinite both;
    }
    .name-rand {
      opacity: 0;
      animation: contribFlash 12s ease-in-out infinite both;
    }
    .name-lit {
      opacity: 1;
      transform: scale(1);
      animation: nameLight 12s ease-out infinite both;
    }
    .name-sweep {
      opacity: 0;
      animation: lightSweep 12s ease-in-out infinite both;
    }
    .meta-block {
      opacity: 1;
      animation: fadeSlide 12s ease-out infinite both;
    }
    @keyframes contribFlash {
      0% { opacity: 0; }
      3% { opacity: 0.95; }
      10% { opacity: 0.95; }
      15% { opacity: 0; }
      100% { opacity: 0; }
    }
    @keyframes nameLight {
      0%, 10% { opacity: 0; transform: scale(0.3); }
      14% { opacity: 1; transform: scale(1.08); }
      17% { opacity: 1; transform: scale(1); }
      83% { opacity: 1; transform: scale(1); }
      89% { opacity: 0; transform: scale(0.3); }
      100% { opacity: 0; transform: scale(0.3); }
    }
    @keyframes lightSweep {
      0%, 20% { opacity: 0; }
      25% { opacity: 0.65; }
      33% { opacity: 0; }
      100% { opacity: 0; }
    }
  `;

  return { width, height, bodySvg, animationCss, title: `${config.shortName} GitHub Profile Header` };
}

// 2. ABOUT CARD (1280x290)
function renderAboutCard(config, theme) {
  const width = 1280;
  const height = 292;
  const commits = (config.about || []).slice(0, 4);
  const startY = 82;
  const rowGap = 48;
  const lineX = 56;
  const lineTop = startY - 4;
  const lineHeight = Math.max(20, (commits.length - 1) * rowGap);

  let rowsSvg = '';
  commits.forEach((entry, i) => {
    const y = startY + i * rowGap;
    const hash = shortHash(entry.message);
    const delay = (0.2 + i * 0.28).toFixed(2);
    const nodeColor = i === 0 ? theme.squares[4] : theme.squares[Math.max(1, 3 - i)];
    const msg = truncateText(entry.message, i === 0 ? 70 : 88);
    const dateStr = entry.date || '';

    const headBadge =
      i === 0
        ? `<rect x="172" y="${y - 16}" width="128" height="24" rx="6" fill="${theme.squares[0]}" stroke="${theme.squares[3]}" stroke-width="1" />
           <text x="182" y="${y}" font-size="13" font-weight="700" fill="${theme.squares[4]}">(HEAD -&gt; main)</text>`
        : '';
    const msgX = i === 0 ? 314 : 172;

    rowsSvg += `
      <g class="commit-row" style="animation-delay:${delay}s">
        <rect x="${lineX - 7}" y="${y - 11}" width="14" height="14" rx="3.5" fill="${nodeColor}" stroke="${theme.card}" stroke-width="2" />
        <text x="86" y="${y}" font-size="15" font-weight="700" fill="${theme.squares[3]}">${escapeXml(hash)}</text>
        ${headBadge}
        <text x="${msgX}" y="${y}" font-size="15" font-weight="400" fill="${theme.text}">${escapeXml(msg)}</text>
        <text x="1244" y="${y}" text-anchor="end" font-size="13.5" font-weight="400" fill="${theme.secondary}">${escapeXml(dateStr)}</text>
      </g>
    `;
  });

  const bodySvg = `
    <rect x="34" y="24" width="14" height="14" rx="3" fill="${theme.squares[3]}" />
    <text x="58" y="36" font-size="16" font-weight="700" fill="${theme.text}">ABOUT</text>
    <text x="1244" y="36" text-anchor="end" font-size="13" font-weight="400" fill="${theme.secondary}">git log --graph --oneline</text>
    <line x1="34" y1="52" x2="1246" y2="52" stroke="${theme.border}" stroke-width="1" />
    <rect class="branch-line" x="${lineX - 1.5}" y="${lineTop}" width="3" height="${lineHeight}" rx="1.5" fill="${theme.squares[2]}" />
    ${rowsSvg}
  `;

  const animationCss = `
    ${COMMON_KEYFRAMES}
    .branch-line {
      transform-box: fill-box;
      transform-origin: top center;
      transform: scaleY(1);
      opacity: 1;
      animation: drawBranch 12s ease-out infinite both;
    }
    .commit-row {
      opacity: 1;
      animation: fadeSlide 12s ease-out infinite both;
    }
    @keyframes drawBranch {
      0% { transform: scaleY(0); opacity: 0.3; }
      14% { transform: scaleY(1); opacity: 1; }
      82% { transform: scaleY(1); opacity: 1; }
      88% { transform: scaleY(0); opacity: 0; }
      100% { transform: scaleY(0); opacity: 0; }
    }
  `;

  return { width, height, bodySvg, animationCss, title: 'About git log' };
}

// 3. STACK CARD (1280x386)
function renderStackCard(config, theme) {
  const width = 1280;
  const height = 386;
  const tools = (config.stack || []).slice(0, 16);
  const cols = 8;
  const tileSize = 134;
  const gap = 18;
  const startX = 41;
  const startY = 74;

  let tilesSvg = '';
  tools.forEach((tool, idx) => {
    const row = Math.floor(idx / cols);
    const col = idx % cols;
    const x = startX + col * (tileSize + gap);
    const y = startY + row * (tileSize + gap);
    const delay = (idx * 0.085).toFixed(3);
    const iconMarkup = renderIconSvg(tool, {
      x: x + (tileSize - 40) / 2,
      y: y + 26,
      size: 40,
      color: theme.text
    });
    const label = truncateText(tool, 15);
    const fontSize = label.length > 12 ? 11.5 : 13;

    tilesSvg += `
      <g class="sq tile" style="animation-delay:${delay}s">
        <rect x="${x}" y="${y}" width="${tileSize}" height="${tileSize}" rx="12" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1.2" />
        <rect x="${x + 10}" y="${y + 10}" width="8" height="8" rx="2" fill="${theme.squares[(idx % 3) + 2]}" />
        ${iconMarkup}
        <text x="${x + tileSize / 2}" y="${y + 106}" text-anchor="middle" font-size="${fontSize}" font-weight="700" fill="${theme.text}">${escapeXml(label)}</text>
      </g>
    `;
  });

  const bodySvg = `
    <rect x="34" y="24" width="14" height="14" rx="3" fill="${theme.squares[3]}" />
    <text x="58" y="36" font-size="16" font-weight="700" fill="${theme.text}">TECH STACK</text>
    <text x="1244" y="36" text-anchor="end" font-size="13" font-weight="400" fill="${theme.secondary}">${tools.length} tools</text>
    <line x1="34" y1="52" x2="1246" y2="52" stroke="${theme.border}" stroke-width="1" />
    ${tilesSvg}
  `;

  const animationCss = `
    .tile {
      opacity: 1;
      transform: scaleX(1);
      animation: flipTile 12s ease-out infinite both;
    }
    @keyframes flipTile {
      0% { opacity: 0; transform: scaleX(0); }
      4% { opacity: 1; transform: scaleX(1.04); }
      6% { opacity: 1; transform: scaleX(1); }
      82% { opacity: 1; transform: scaleX(1); }
      88% { opacity: 0; transform: scaleX(0); }
      100% { opacity: 0; transform: scaleX(0); }
    }
  `;

  return { width, height, bodySvg, animationCss, title: 'Tech Stack' };
}

// 4. STATS CARD (630x360)
function renderStatsCard(ghData, theme) {
  const width = 630;
  const height = 360;
  const s = ghData.stats;
  const items = [
    { label: 'Commits', value: s.commits },
    { label: 'PRs', value: s.pullRequests },
    { label: 'Issues', value: s.issues },
    { label: 'Stars', value: s.stars },
    { label: 'Repos', value: s.repos }
  ];

  const maxBlocks = 10;
  const blockW = 54;
  const blockH = 14;
  const blockGap = 4;
  const baseLineY = 296;
  const colCenters = [92, 204, 315, 426, 538];

  let towersSvg = '';
  items.forEach((item, colIdx) => {
    const cx = colCenters[colIdx];
    const x = cx - blockW / 2;
    const v = Math.max(0, item.value || 0);
    const numBlocks =
      v === 0 ? 0 : Math.min(maxBlocks, Math.max(1, Math.round((Math.log10(v + 1) / Math.log10(1000)) * maxBlocks)));

    // Subtle empty background slots for tower height context
    for (let b = 0; b < maxBlocks; b++) {
      const by = baseLineY - (b + 1) * (blockH + blockGap);
      towersSvg += `<rect x="${x}" y="${by}" width="${blockW}" height="${blockH}" rx="3" fill="${theme.squares[0]}" opacity="0.38" />`;
    }

    for (let b = 0; b < numBlocks; b++) {
      const by = baseLineY - (b + 1) * (blockH + blockGap);
      const shadeIdx = Math.min(4, Math.max(1, Math.ceil(((b + 1) / maxBlocks) * 4)));
      const delay = (colIdx * 0.14 + b * 0.065).toFixed(3);
      towersSvg += `<rect class="sq stat-block" x="${x}" y="${by}" width="${blockW}" height="${blockH}" rx="3" fill="${theme.squares[shadeIdx]}" style="animation-delay:${delay}s" />`;
    }

    const topY = baseLineY - numBlocks * (blockH + blockGap) - 9;
    const labelDelay = (colIdx * 0.14 + Math.max(1, numBlocks) * 0.065).toFixed(3);
    towersSvg += `
      <text class="stat-num" x="${cx}" y="${topY}" text-anchor="middle" font-size="16" font-weight="700" fill="${theme.text}" stroke="${theme.card}" stroke-width="4" paint-order="stroke" style="animation-delay:${labelDelay}s">${v}</text>
      <text x="${cx}" y="324" text-anchor="middle" font-size="13" font-weight="700" fill="${theme.secondary}">${escapeXml(item.label)}</text>
    `;
  });

  const sampleBadge = ghData.isSample ? renderSampleBadge(508, 19, theme) : '';
  const followersX = ghData.isSample ? 496 : 602;

  const bodySvg = `
    <rect x="28" y="23" width="14" height="14" rx="3" fill="${theme.squares[3]}" />
    <text x="50" y="35" font-size="16" font-weight="700" fill="${theme.text}">STATS</text>
    <text x="${followersX}" y="35" text-anchor="end" font-size="12.5" font-weight="400" fill="${theme.secondary}">Followers: ${s.followers ?? 0}</text>
    ${sampleBadge}
    <line x1="28" y1="52" x2="602" y2="52" stroke="${theme.border}" stroke-width="1" />
    <line x1="48" y1="${baseLineY + 2}" x2="582" y2="${baseLineY + 2}" stroke="${theme.border}" stroke-width="1.5" />
    ${towersSvg}
  `;

  const animationCss = `
    ${COMMON_KEYFRAMES}
    .stat-block {
      opacity: 1;
      transform: translateY(0);
      animation: dropBlock 12s cubic-bezier(0.22, 1, 0.36, 1) infinite both;
    }
    .stat-num {
      opacity: 1;
      animation: fadeSlide 12s ease-out infinite both;
    }
    @keyframes dropBlock {
      0% { opacity: 0; transform: translateY(-24px); }
      4.5% { opacity: 1; transform: translateY(2px); }
      6.5% { opacity: 1; transform: translateY(0); }
      82% { opacity: 1; transform: translateY(0); }
      88% { opacity: 0; transform: translateY(8px); }
      100% { opacity: 0; transform: translateY(-24px); }
    }
  `;

  return { width, height, bodySvg, animationCss, title: 'GitHub Stats' };
}

// 5. LANGUAGES CARD (630x360)
function renderLanguagesCard(ghData, theme) {
  const width = 630;
  const height = 360;
  const rawLangs = (ghData.languages || []).filter((l) => l.bytes > 0);
  const totalBytes = rawLangs.reduce((sum, l) => sum + l.bytes, 0) || 1;

  // Top 4 + Other (or top 5)
  const top = rawLangs.slice(0, 4);
  const restBytes = rawLangs.slice(4).reduce((sum, l) => sum + l.bytes, 0);
  if (rawLangs.length === 5) {
    top.push(rawLangs[4]);
  } else if (restBytes > 0) {
    top.push({ name: 'Other', bytes: restBytes });
  }

  // Largest-remainder allocation to sum to exactly 100 squares
  const exact = top.map((l) => (l.bytes / totalBytes) * 100);
  const counts = exact.map((v) => Math.floor(v));
  let remainder = 100 - counts.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, idx) => ({ idx, frac: v - counts[idx] }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < remainder; i++) {
    counts[order[i % order.length].idx] += 1;
  }

  const langColors = [
    theme.squares[4],
    theme.squares[3],
    theme.squares[2],
    theme.squares[1],
    theme.secondary
  ];

  // Expand into 100 square cells
  const cellColors = [];
  top.forEach((lang, idx) => {
    for (let k = 0; k < counts[idx]; k++) {
      cellColors.push(langColors[idx % langColors.length]);
    }
  });
  while (cellColors.length < 100) cellColors.push(theme.squares[0]);

  const gridX = 34;
  const gridY = 82;
  const sqSize = 20;
  const sqGap = 4;

  let gridSvg = '';
  for (let i = 0; i < 100; i++) {
    const row = Math.floor(i / 10);
    const col = i % 10;
    const x = gridX + col * (sqSize + sqGap);
    const y = gridY + row * (sqSize + sqGap);
    const delay = (i * 0.015).toFixed(3);
    gridSvg += `<rect class="sq lang-sq" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="4" fill="${cellColors[i]}" style="animation-delay:${delay}s" />`;
  }

  let legendSvg = '';
  top.forEach((lang, idx) => {
    const ly = 96 + idx * 44;
    const pct = exact[idx].toFixed(1);
    const delay = (0.2 + idx * 0.16).toFixed(2);
    legendSvg += `
      <g class="lang-leg" style="animation-delay:${delay}s">
        <rect x="312" y="${ly - 13}" width="16" height="16" rx="4" fill="${langColors[idx % langColors.length]}" />
        <text x="338" y="${ly}" font-size="15" font-weight="700" fill="${theme.text}">${escapeXml(truncateText(lang.name, 16))}</text>
        <text x="596" y="${ly}" text-anchor="end" font-size="14" font-weight="400" fill="${theme.secondary}">${pct}%</text>
        <rect x="312" y="${ly + 10}" width="284" height="5" rx="2.5" fill="${theme.squares[0]}" />
        <rect x="312" y="${ly + 10}" width="${Math.max(4, Math.round((counts[idx] / 100) * 284))}" height="5" rx="2.5" fill="${langColors[idx % langColors.length]}" />
      </g>
    `;
  });

  const sampleBadge = ghData.isSample ? renderSampleBadge(508, 19, theme) : '';

  const bodySvg = `
    <rect x="28" y="23" width="14" height="14" rx="3" fill="${theme.squares[3]}" />
    <text x="50" y="35" font-size="16" font-weight="700" fill="${theme.text}">LANGUAGES</text>
    ${sampleBadge}
    <line x1="28" y1="52" x2="602" y2="52" stroke="${theme.border}" stroke-width="1" />
    ${gridSvg}
    ${legendSvg}
  `;

  const animationCss = `
    ${COMMON_KEYFRAMES}
    .lang-sq {
      opacity: 1;
      transform: scale(1);
      animation: popIn 12s ease-out infinite both;
    }
    .lang-leg {
      opacity: 1;
      animation: fadeSlide 12s ease-out infinite both;
    }
  `;

  return { width, height, bodySvg, animationCss, title: 'Languages Breakdown' };
}

// 6. STREAK CARD (1280x316)
function renderStreakCard(ghData, theme, mode) {
  const width = 1280;
  const height = 316;
  const weeks = (ghData.calendar?.weeks || []).slice(-53);
  const { longest, current, longestDateOrderMap } = computeStreaks(weeks);
  const total = ghData.calendar?.totalContributions ?? 0;

  const allCounts = weeks.flatMap((w) => (w.contributionDays || []).map((d) => d.contributionCount || 0));
  const maxCount = Math.max(1, ...allCounts);

  const graphX = 36;
  const graphY = 104;
  const pitch = 15.5;
  const sqSize = 12;

  let monthLabelsSvg = '';
  let lastMonth = -1;
  let calendarSvg = '';
  let streakOverlaySvg = '';
  const streakTotal = Math.max(1, longest.count);
  const highlightRing = mode === 'light' ? theme.text : '#FFFFFF';
  const highlightFill = mode === 'light' ? theme.squares[4] : theme.squares[4];

  weeks.forEach((week, wIdx) => {
    const days = week.contributionDays || [];
    if (days[0]?.date) {
      const m = new Date(days[0].date + 'T00:00:00Z').getUTCMonth();
      if (m !== lastMonth) {
        lastMonth = m;
        const label = new Date(days[0].date + 'T00:00:00Z').toLocaleDateString('en-US', {
          month: 'short',
          timeZone: 'UTC'
        });
        monthLabelsSvg += `<text x="${(graphX + wIdx * pitch).toFixed(1)}" y="88" font-size="11.5" font-weight="400" fill="${theme.secondary}">${label}</text>`;
      }
    }

    days.forEach((day) => {
      const dIdx = day.weekday ?? 0;
      const x = (graphX + wIdx * pitch).toFixed(1);
      const y = (graphY + dIdx * pitch).toFixed(1);
      const c = day.contributionCount || 0;
      const level = c === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((c / maxCount) * 4)));
      const delay = (wIdx * 0.014).toFixed(3);

      calendarSvg += `<rect class="sq cal-sq" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="2.5" fill="${theme.squares[level]}" style="animation-delay:${delay}s" />`;

      if (longestDateOrderMap.has(day.date)) {
        const step = longestDateOrderMap.get(day.date);
        const sDelay = (0.9 + (step / streakTotal) * 1.45).toFixed(3);
        streakOverlaySvg += `<rect class="sq streak-hi" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="2.5" fill="${highlightFill}" stroke="${highlightRing}" stroke-width="1.4" style="animation-delay:${sDelay}s" />`;
      }
    });
  });

  // Legend beneath graph
  let graphLegend = `<text x="${graphX}" y="242" font-size="11.5" fill="${theme.secondary}">Less</text>`;
  for (let i = 0; i < 5; i++) {
    graphLegend += `<rect x="${graphX + 38 + i * 16}" y="232" width="12" height="12" rx="2.5" fill="${theme.squares[i]}" />`;
  }
  graphLegend += `<text x="${graphX + 124}" y="242" font-size="11.5" fill="${theme.secondary}">More</text>`;
  graphLegend += `<rect x="${graphX + 200}" y="232" width="12" height="12" rx="2.5" fill="${highlightFill}" stroke="${highlightRing}" stroke-width="1.3" />`;
  graphLegend += `<text x="${graphX + 219}" y="242" font-size="11.5" fill="${theme.secondary}">Longest streak</text>`;

  // Right stats panels
  const panelX = 886;
  const panelW = 360;
  const panels = [
    {
      label: 'Total Contributions',
      value: `${total}`,
      sub: 'Past 12 months'
    },
    {
      label: 'Current Streak',
      value: `${current.count} days`,
      sub: current.count > 0 ? `${formatShortDate(current.start)} - ${formatShortDate(current.end)}` : 'No active streak'
    },
    {
      label: 'Longest Streak',
      value: `${longest.count} days`,
      sub: longest.count > 0 ? `${formatShortDate(longest.start)} - ${formatShortDate(longest.end)}` : 'No streak recorded'
    }
  ];

  let panelsSvg = '';
  panels.forEach((p, idx) => {
    const py = 74 + idx * 74;
    const delay = (0.35 + idx * 0.25).toFixed(2);
    panelsSvg += `
      <g class="streak-stat" style="animation-delay:${delay}s">
        <rect x="${panelX}" y="${py}" width="${panelW}" height="62" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1" />
        <rect x="${panelX + 14}" y="${py + 16}" width="10" height="10" rx="2.5" fill="${idx === 2 ? highlightFill : theme.squares[3]}" />
        <text x="${panelX + 32}" y="${py + 26}" font-size="13" font-weight="700" fill="${theme.secondary}">${escapeXml(p.label)}</text>
        <text x="${panelX + 32}" y="${py + 47}" font-size="11.5" font-weight="400" fill="${theme.secondary}">${escapeXml(p.sub)}</text>
        <text x="${panelX + panelW - 16}" y="${py + 38}" text-anchor="end" font-size="20" font-weight="700" fill="${theme.text}">${escapeXml(p.value)}</text>
      </g>
    `;
  });

  const sampleBadge = ghData.isSample ? renderSampleBadge(1148, 19, theme) : '';

  const bodySvg = `
    <rect x="34" y="23" width="14" height="14" rx="3" fill="${theme.squares[3]}" />
    <text x="58" y="35" font-size="16" font-weight="700" fill="${theme.text}">CONTRIBUTIONS &amp; STREAK</text>
    ${sampleBadge}
    <line x1="34" y1="52" x2="1246" y2="52" stroke="${theme.border}" stroke-width="1" />
    ${monthLabelsSvg}
    ${calendarSvg}
    ${streakOverlaySvg}
    ${graphLegend}
    ${panelsSvg}
  `;

  const animationCss = `
    ${COMMON_KEYFRAMES}
    .cal-sq {
      opacity: 1;
      transform: scale(1);
      animation: popIn 13s ease-out infinite both;
    }
    .streak-hi {
      opacity: 1;
      transform: scale(1);
      animation: streakPop 13s ease-out infinite both;
    }
    .streak-stat {
      opacity: 1;
      animation: fadeSlide 13s ease-out infinite both;
    }
    @keyframes streakPop {
      0%, 6% { opacity: 0; transform: scale(0.35); }
      10% { opacity: 1; transform: scale(1.25); }
      13% { opacity: 1; transform: scale(1); }
      82% { opacity: 1; transform: scale(1); }
      88% { opacity: 0; transform: scale(0.35); }
      100% { opacity: 0; transform: scale(0.35); }
    }
  `;

  return { width, height, bodySvg, animationCss, title: 'Contributions and Streak' };
}

// 7A. PROJECTS HEADING CARD (1280x76)
function renderProjectsHeadingCard(config, theme) {
  const width = 1280;
  const height = 76;
  const count = (config.projects || []).length;
  let squares = '';
  for (let i = 0; i < 6; i++) {
    const shade = theme.squares[Math.min(4, Math.max(1, i % 5))];
    squares += `<rect class="sq h-sq" x="${34 + i * 18}" y="31" width="14" height="14" rx="3" fill="${shade}" style="animation-delay:${(i * 0.08).toFixed(2)}s" />`;
  }

  const bodySvg = `
    ${squares}
    <text x="156" y="44" font-size="18" font-weight="700" fill="${theme.text}">FEATURED PROJECTS</text>
    <text x="1244" y="43" text-anchor="end" font-size="13.5" font-weight="400" fill="${theme.secondary}">${count} repositories</text>
  `;

  const animationCss = `
    ${COMMON_KEYFRAMES}
    .h-sq {
      opacity: 1;
      transform: scale(1);
      animation: popIn 12s ease-out infinite both;
    }
  `;

  return { width, height, bodySvg, animationCss, title: 'Featured Projects' };
}

// 7B. PROJECT CARD (630x192)
function renderProjectCard(project, index, theme) {
  const width = 630;
  const height = 192;
  const descLines = wrapTextLines(project.description, 56, 2);
  const tags = (project.tags || []).slice(0, 3);
  const langColor = theme.squares[4];

  let tagsSvg = '';
  let tagX = 598;
  for (let i = tags.length - 1; i >= 0; i--) {
    const t = `#${tags[i]}`;
    const pillW = Math.max(54, t.length * 8.2 + 20);
    tagX -= pillW;
    const delay = (0.35 + i * 0.1).toFixed(2);
    tagsSvg += `
      <g class="sq tag-pill" style="animation-delay:${delay}s">
        <rect x="${tagX}" y="142" width="${pillW}" height="26" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1" />
        <text x="${tagX + pillW / 2}" y="159" text-anchor="middle" font-size="12" font-weight="700" fill="${theme.secondary}">${escapeXml(t)}</text>
      </g>
    `;
    tagX -= 8;
  }

  // Subtle decorative square accent in top-right corner
  let cornerSquares = '';
  for (let i = 0; i < 4; i++) {
    const shade = theme.squares[((i + index) % 4) + 1];
    cornerSquares += `<rect class="sq p-sq" x="${532 + i * 16}" y="28" width="12" height="12" rx="2.5" fill="${shade}" style="animation-delay:${(i * 0.09).toFixed(2)}s" />`;
  }

  const descSvg = descLines
    .map(
      (line, i) =>
        `<text x="30" y="${90 + i * 22}" font-size="14" font-weight="400" fill="${theme.secondary}">${escapeXml(line)}</text>`
    )
    .join('');

  const bodySvg = `
    <g class="proj-body" style="animation-delay:${(index * 0.12).toFixed(2)}s">
      ${renderIconSvg('repo', { x: 30, y: 24, size: 22, color: theme.squares[4] })}
      <text x="62" y="41" font-size="18" font-weight="700" fill="${theme.text}">${escapeXml(truncateText(project.name, 30))}</text>
      ${cornerSquares}
      <line x1="30" y1="58" x2="600" y2="58" stroke="${theme.border}" stroke-width="1" />
      ${descSvg}
      <rect class="sq p-sq" x="30" y="149" width="12" height="12" rx="3" fill="${langColor}" style="animation-delay:0.25s" />
      <text x="50" y="160" font-size="13.5" font-weight="700" fill="${theme.text}">${escapeXml(project.language || 'Code')}</text>
      ${tagsSvg}
    </g>
  `;

  const animationCss = `
    ${COMMON_KEYFRAMES}
    .proj-body {
      opacity: 1;
      animation: fadeSlide 12s ease-out infinite both;
    }
    .p-sq, .tag-pill {
      opacity: 1;
      transform: scale(1);
      animation: popIn 12s ease-out infinite both;
    }
  `;

  return { width, height, bodySvg, animationCss, title: `Project ${project.name}` };
}

// 8. LINK BUTTON CARD (305x92)
function renderLinkCard(link, index, theme) {
  const width = 305;
  const height = 92;
  const delay = (index * 0.14).toFixed(2);
  const iconMarkup = renderIconSvg(link.icon || link.name, {
    x: 31,
    y: 31,
    size: 30,
    color: theme.squares[4]
  });

  const bodySvg = `
    <g class="sq link-wrap" style="animation-delay:${delay}s">
      <rect x="18" y="18" width="56" height="56" rx="11" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1" />
      ${iconMarkup}
      <text x="90" y="42" font-size="17" font-weight="700" fill="${theme.text}">${escapeXml(link.name)}</text>
      <text x="90" y="64" font-size="13" font-weight="400" fill="${theme.secondary}">${escapeXml(truncateText(link.label || '', 21))}</text>
    </g>
  `;

  const animationCss = `
    ${COMMON_KEYFRAMES}
    .link-wrap {
      opacity: 1;
      transform: scale(1);
      animation: popIn 12s ease-out infinite both;
    }
  `;

  return { width, height, bodySvg, animationCss, title: `${link.name} link` };
}

// 9. FOOTER CARD (1280x124)
function renderFooterCard(theme) {
  const width = 1280;
  const height = 124;
  const barCount = 44;
  const barX = 36;
  const barY = 58;
  const pitch = 27.5;
  const sqSize = 20;

  let barSvg = '';
  for (let i = 0; i < barCount; i++) {
    const x = (barX + i * pitch).toFixed(1);
    const shadeIdx = Math.min(4, Math.max(1, Math.ceil(((i + 1) / barCount) * 4)));
    const delay = (0.15 + i * 0.032).toFixed(3);
    barSvg += `<rect x="${x}" y="${barY}" width="${sqSize}" height="${sqSize}" rx="4" fill="${theme.squares[0]}" />`;
    barSvg += `<rect class="sq bar-sq" x="${x}" y="${barY}" width="${sqSize}" height="${sqSize}" rx="4" fill="${theme.squares[shadeIdx]}" style="animation-delay:${delay}s" />`;
  }

  const bodySvg = `
    <rect x="36" y="24" width="12" height="12" rx="2.5" fill="${theme.squares[4]}" />
    <text x="58" y="35" font-size="15" font-weight="700" fill="${theme.text}">$ git push origin main</text>
    ${barSvg}
    <g class="status-done" style="animation-delay:1.65s">
      <rect x="36" y="92" width="10" height="10" rx="2.5" fill="${theme.squares[3]}" />
      <text x="54" y="102" font-size="13.5" font-weight="700" fill="${theme.secondary}">Everything up-to-date</text>
    </g>
  `;

  const animationCss = `
    ${COMMON_KEYFRAMES}
    .bar-sq {
      opacity: 1;
      transform: scale(1);
      animation: popIn 12s ease-out infinite both;
    }
    .status-done {
      opacity: 1;
      animation: fadeSlide 12s ease-out infinite both;
    }
  `;

  return { width, height, bodySvg, animationCss, title: 'git push origin main footer' };
}

function buildReadme(config) {
  const picture = (name, alt, widthAttr) => `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg">
  <img alt="${escapeXml(alt)}" src="profile/cards/${name}-light.svg" width="${widthAttr}">
</picture>`;

  const linkPic = (name, alt) => `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg">
  <img alt="${escapeXml(alt)}" src="profile/cards/${name}-light.svg" width="23%">
</picture>`;

  const projects = (config.projects || []).slice(0, 4);
  const links = (config.links || []).slice(0, 4);

  const projectPair1 = projects
    .slice(0, 2)
    .map((p, i) => `<a href="${escapeXml(p.url)}">${picture(`project-${i + 1}`, `${p.name} — ${p.description}`, '49%')}</a>`)
    .join('\n');

  const projectPair2 = projects
    .slice(2, 4)
    .map((p, i) => `<a href="${escapeXml(p.url)}">${picture(`project-${i + 3}`, `${p.name} — ${p.description}`, '49%')}</a>`)
    .join('\n');

  const linksRow = links
    .map((l, i) => `<a href="${escapeXml(l.url)}">${linkPic(`link-${i + 1}`, `${l.name}: ${l.label || l.url}`)}</a>`)
    .join('\n');

  return `<p align="center">
${picture('header', `${config.shortName} — ${config.role}`, '100%')}
</p>

<p align="center">
${picture('about', 'About me git log', '100%')}
</p>

<p align="center">
${picture('stack', 'Tech stack', '100%')}
</p>

<p align="center">
${picture('stats', 'GitHub stats', '49%')}
${picture('languages', 'Most used languages', '49%')}
</p>

<p align="center">
${picture('streak', 'GitHub contributions and streak', '100%')}
</p>

<p align="center">
${picture('projects-heading', 'Featured projects', '100%')}
</p>

<p align="center">
${projectPair1}
</p>

<p align="center">
${projectPair2}
</p>

<p align="center">
${linksRow}
</p>

<p align="center">
${picture('footer', 'git push origin main — Everything up-to-date', '100%')}
</p>
`;
}

async function main() {
  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  const ghData = fs.existsSync(GITHUB_DATA_PATH)
    ? { isSample: false, ...JSON.parse(fs.readFileSync(GITHUB_DATA_PATH, 'utf8')) }
    : getSampleGitHubData(config.username);

  const avatarStyle = config.avatar?.style || 'mosaic';
  const avatarAsset =
    avatarStyle === 'photo'
      ? { style: 'photo', dataUri: await buildAvatarDataUri(ROOT, config.avatar, 370) }
      : { style: 'mosaic', grid: await buildAvatarGrid(ROOT, config.avatar) };
  const fontEmbedder = new FontEmbedder(FONTS_DIR);

  fs.mkdirSync(CARDS_DIR, { recursive: true });

  const specs = [
    { name: 'header', render: (theme, mode) => renderHeaderCard(config, avatarAsset, theme, mode) },
    { name: 'about', render: (theme) => renderAboutCard(config, theme) },
    { name: 'stack', render: (theme) => renderStackCard(config, theme) },
    { name: 'stats', render: (theme) => renderStatsCard(ghData, theme) },
    { name: 'languages', render: (theme) => renderLanguagesCard(ghData, theme) },
    { name: 'streak', render: (theme, mode) => renderStreakCard(ghData, theme, mode) },
    { name: 'projects-heading', render: (theme) => renderProjectsHeadingCard(config, theme) },
    ...(config.projects || []).slice(0, 4).map((proj, i) => ({
      name: `project-${i + 1}`,
      render: (theme) => renderProjectCard(proj, i, theme)
    })),
    ...(config.links || []).slice(0, 4).map((lnk, i) => ({
      name: `link-${i + 1}`,
      render: (theme) => renderLinkCard(lnk, i, theme)
    })),
    { name: 'footer', render: (theme) => renderFooterCard(theme) }
  ];

  let written = 0;
  for (const spec of specs) {
    // Render light and dark variants and subset font once per card
    const lightData = spec.render(config.colors.light, 'light');
    const darkData = spec.render(config.colors.dark, 'dark');
    const chars = collectSvgText(lightData.bodySvg) + collectSvgText(darkData.bodySvg);
    const fontCss = await fontEmbedder.buildFontCss(chars);

    for (const [mode, data] of [
      ['light', lightData],
      ['dark', darkData]
    ]) {
      const svg = wrapCardSvg({
        width: data.width,
        height: data.height,
        theme: config.colors[mode],
        fontCss,
        animationCss: data.animationCss,
        bodySvg: data.bodySvg,
        title: data.title
      });
      const outFile = path.join(CARDS_DIR, `${spec.name}-${mode}.svg`);
      fs.writeFileSync(outFile, svg, 'utf8');
      written++;
    }
  }

  fs.writeFileSync(README_PATH, buildReadme(config), 'utf8');
  console.log(
    `Rendered ${written} SVG cards (${specs.length} x light/dark) to profile/cards/ (${ghData.isSample ? 'sample data' : 'live GitHub data'}) and updated README.md.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
