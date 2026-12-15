import * as simpleIcons from 'simple-icons';

const SLUG_ALIASES = {
  'node.js': 'nodedotjs',
  'nodejs': 'nodedotjs',
  'jetpack compose': 'jetpackcompose',
  'compose': 'jetpackcompose',
  'c++': 'cplusplus',
  'c#': 'csharp',
  'express.js': 'express',
  'next.js': 'nextdotjs',
  'tailwind': 'tailwindcss',
  'tailwindcss': 'tailwindcss',
  'postgresql': 'postgresql',
  'postgres': 'postgresql',
  'vscode': 'visualstudiocode',
  'email': 'mail'
};

const iconIndex = new Map();
for (const value of Object.values(simpleIcons)) {
  if (value && typeof value === 'object' && value.slug && value.path) {
    iconIndex.set(value.slug.toLowerCase(), value);
    if (value.title) {
      iconIndex.set(value.title.toLowerCase(), value);
    }
  }
}

/**
 * Returns simple line-icon SVG primitives (in a 0 0 24 24 viewBox) for icons missing from simple-icons.
 */
function fallbackLineIcon(name) {
  const key = name.toLowerCase().trim();

  if (key === 'linkedin') {
    return {
      kind: 'stroke',
      body: `
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <line x1="8" y1="11" x2="8" y2="17" />
        <circle cx="8" cy="7.5" r="0.8" fill="currentColor" stroke="none" />
        <path d="M12 17v-6" />
        <path d="M12 13a3 3 0 0 1 6 0v4" />
      `
    };
  }

  if (key === 'email' || key === 'mail' || key === 'gmail') {
    return {
      kind: 'stroke',
      body: `
        <rect x="3" y="5" width="18" height="14" rx="2.5" />
        <path d="M4 7l8 6 8-6" />
      `
    };
  }

  if (key === 'repo' || key === 'repository') {
    return {
      kind: 'stroke',
      body: `
        <path d="M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4z" />
        <path d="M5 17h14" />
        <path d="M9 8h6" />
      `
    };
  }

  // Generic minimal square-grid code line icon
  return {
    kind: 'stroke',
    body: `
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="M9 9l-3 3 3 3" />
      <path d="M15 9l3 3-3 3" />
      <line x1="13" y1="8" x2="11" y2="16" />
    `
  };
}

/**
 * Resolves an SVG icon string scaled to `size` at `(x, y)` using simple-icons or a line-icon fallback.
 */
export function renderIconSvg(name, { x, y, size, color }) {
  const rawKey = (name || '').toLowerCase().trim();
  const alias = SLUG_ALIASES[rawKey];
  const normalized = rawKey.replace(/[^a-z0-9]/g, '');

  const si =
    iconIndex.get(rawKey) ||
    (alias ? iconIndex.get(alias) : null) ||
    iconIndex.get(normalized);

  if (si && si.path) {
    const scale = size / 24;
    return `<g transform="translate(${x}, ${y}) scale(${scale.toFixed(4)})"><path d="${si.path}" fill="${color}" /></g>`;
  }

  const fb = fallbackLineIcon(name);
  const scale = size / 24;
  const body = fb.body.replace(/currentColor/g, color);
  return `<g transform="translate(${x}, ${y}) scale(${scale.toFixed(4)})" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${body}</g>`;
}
