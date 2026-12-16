import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import subsetFont from 'subset-font';

export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function shortHash(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 7);
}

function parseHex(hex) {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function toHex([r, g, b]) {
  return (
    '#' +
    [r, g, b]
      .map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function mixHex(hexA, hexB, t) {
  const [r1, g1, b1] = parseHex(hexA);
  const [r2, g2, b2] = parseHex(hexB);
  return toHex([r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t]);
}

/**
 * Builds 7 shades for the 40x40 face grid (indices 1..7; index 0 is empty square).
 * Index 1 = brightest skin highlight, index 7 = darkest hair/shadow.
 * Flips direction between light and dark mode so the portrait always reads naturally as a face.
 */
export function buildAvatarShades(theme, mode) {
  const sq = theme.squares; // [empty, s1, s2, s3, s4]
  if (mode === 'light') {
    const deep = mixHex(sq[4], theme.text, 0.48);
    return [
      sq[0],
      sq[1],
      mixHex(sq[1], sq[2], 0.55),
      sq[2],
      mixHex(sq[2], sq[3], 0.6),
      sq[3],
      sq[4],
      deep
    ];
  }

  // Dark mode: brightest skin -> light cream/coral, darkest hair/shirt -> visible deep green above empty
  const brightSkin = mixHex(sq[4], theme.text, 0.72);
  const midSkin = mixHex(sq[4], theme.text, 0.25);
  const deepHair = mixHex(sq[1], sq[2], 0.25);
  return [
    sq[0],
    brightSkin,
    midSkin,
    sq[4],
    sq[3],
    sq[2],
    mixHex(sq[1], sq[2], 0.65),
    deepHair
  ];
}

export class FontEmbedder {
  constructor(fontsDir) {
    this.regularBuf = fs.readFileSync(path.join(fontsDir, 'JetBrainsMono-Regular.ttf'));
    this.boldBuf = fs.readFileSync(path.join(fontsDir, 'JetBrainsMono-Bold.ttf'));
  }

  async buildFontCss(textSamples, { includeBold = true } = {}) {
    const uniqueChars = [...new Set([' ', ...String(textSamples || '')])].join('');
    const regularSub = await subsetFont(this.regularBuf, uniqueChars, { targetFormat: 'woff2' });
    let css = `
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 400;
  src: url('data:font/woff2;base64,${regularSub.toString('base64')}') format('woff2');
}`;

    if (includeBold) {
      const boldSub = await subsetFont(this.boldBuf, uniqueChars, { targetFormat: 'woff2' });
      css += `
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 700;
  src: url('data:font/woff2;base64,${boldSub.toString('base64')}') format('woff2');
}`;
    }
    return css;
  }
}

/**
 * Extracts all visible text content from SVG markup so font subsetting includes every glyph used.
 */
export function collectSvgText(svgFragment) {
  const matches = svgFragment.match(/<text\b[^>]*>([\s\S]*?)<\/text>/g) || [];
  let collected = '';
  for (const m of matches) {
    const inner = m
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'");
    collected += inner;
  }
  return collected;
}

export function wrapCardSvg({ width, height, theme, fontCss, animationCss, bodySvg, title }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
  <style>
    /*<![CDATA[*/
    ${fontCss}
    svg {
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    text {
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .sq {
      transform-box: fill-box;
      transform-origin: center;
    }
    ${animationCss}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
      }
    }
    /*]]>*/
  </style>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="14" fill="${theme.card}" stroke="${theme.border}" stroke-width="1.5" />
  ${bodySvg}
</svg>
`;
}

export function renderSampleBadge(x, y, theme) {
  return `<g transform="translate(${x}, ${y})">
    <rect x="0" y="0" width="96" height="22" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1" />
    <rect x="8" y="7" width="8" height="8" rx="2" fill="${theme.squares[3]}" />
    <text x="21" y="15" font-size="10.5" font-weight="700" fill="${theme.secondary}">Sample data</text>
  </g>`;
}

export function formatShortDate(isoDate) {
  if (!isoDate) return '';
  const d = new Date(isoDate + 'T00:00:00Z');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

export function computeStreaks(weeks) {
  const allDays = [];
  for (const w of weeks || []) {
    for (const d of w.contributionDays || []) {
      allDays.push({
        date: d.date,
        count: d.contributionCount ?? 0,
        weekday: d.weekday ?? 0
      });
    }
  }

  allDays.sort((a, b) => a.date.localeCompare(b.date));

  let longest = { count: 0, start: null, end: null, dates: [] };
  let run = { count: 0, start: null, end: null, dates: [] };

  for (const day of allDays) {
    if (day.count > 0) {
      if (run.count === 0) run.start = day.date;
      run.count += 1;
      run.end = day.date;
      run.dates.push(day.date);
      if (run.count > longest.count) {
        longest = { ...run, dates: [...run.dates] };
      }
    } else {
      run = { count: 0, start: null, end: null, dates: [] };
    }
  }

  // Current streak: walk backwards from the last day (allow today to be 0 if yesterday was active)
  let current = { count: 0, start: null, end: null };
  if (allDays.length > 0) {
    let idx = allDays.length - 1;
    if (allDays[idx].count === 0 && idx > 0 && allDays[idx - 1].count > 0) {
      idx -= 1;
    }
    while (idx >= 0 && allDays[idx].count > 0) {
      if (current.count === 0) current.end = allDays[idx].date;
      current.start = allDays[idx].date;
      current.count += 1;
      idx -= 1;
    }
  }

  return {
    longest,
    current,
    longestDatesOrdered: longest.dates,
    longestDateOrderMap: new Map(longest.dates.map((d, i) => [d, i]))
  };
}

/**
 * Deterministic sample GitHub dataset used only when profile/data/github.json does not exist.
 */
export function getSampleGitHubData(username) {
  const weeks = [];
  const end = new Date('2026-12-15T00:00:00Z');
  // Align to the Sunday 52 weeks earlier
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 52 * 7 - start.getUTCDay());

  let total = 0;
  let dayCursor = new Date(start);
  for (let w = 0; w < 53; w++) {
    const contributionDays = [];
    for (let d = 0; d < 7; d++) {
      if (dayCursor > end) break;
      const iso = dayCursor.toISOString().slice(0, 10);
      // Craft a sample year with a clear 18-day longest streak in weeks 28..30 and active recent streak
      let count = 0;
      const idx = w * 7 + d;
      if (idx >= 198 && idx <= 215) {
        count = 3 + ((idx * 7) % 6);
      } else if (w >= 50 && d <= 2) {
        count = 2 + (idx % 4);
      } else if ((w * 13 + d * 7) % 5 !== 0) {
        count = (w * 3 + d * 5) % 6;
      }
      total += count;
      contributionDays.push({ date: iso, contributionCount: count, weekday: d });
      dayCursor.setUTCDate(dayCursor.getUTCDate() + 1);
    }
    if (contributionDays.length > 0) {
      weeks.push({ contributionDays });
    }
  }

  return {
    isSample: true,
    username,
    stats: {
      commits: 412,
      pullRequests: 28,
      issues: 19,
      stars: 14,
      repos: 16,
      followers: 4
    },
    languages: [
      { name: 'Kotlin', bytes: 420000 },
      { name: 'Python', bytes: 240000 },
      { name: 'JavaScript', bytes: 180000 },
      { name: 'Dart', bytes: 110000 },
      { name: 'SQL', bytes: 50000 }
    ],
    calendar: {
      totalContributions: total,
      weeks
    }
  };
}
