import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CARDS_DIR = path.join(__dirname, 'cards');
const CONFIG_PATH = path.join(__dirname, 'config.json');

const PORT = Number(process.env.PORT || 4173);

function renderColumn(mode, config) {
  const projects = (config.projects || []).slice(0, 4);
  const links = (config.links || []).slice(0, 4);
  const bg = mode === 'light' ? '#ffffff' : '#0d1117';
  const fg = mode === 'light' ? '#1f2328' : '#e6edf3';
  const border = mode === 'light' ? '#d0d7de' : '#30363d';

  const img = (name, width) =>
    `<img src="/cards/${name}-${mode}.svg" alt="${name} (${mode})" style="width:${width};height:auto;display:inline-block;vertical-align:top;">`;

  return `
    <section class="pane" style="background:${bg};color:${fg};border:1px solid ${border};">
      <div class="pane-head" style="border-bottom:1px solid ${border};">
        <span>GitHub README — ${mode.toUpperCase()} MODE</span>
        <span>896px width</span>
      </div>
      <div class="readme">
        <div class="row">${img('header', '100%')}</div>
        <div class="row">${img('about', '100%')}</div>
        <div class="row">${img('stack', '100%')}</div>
        <div class="row pair">${img('stats', '49%')}${img('languages', '49%')}</div>
        <div class="row">${img('streak', '100%')}</div>
        <div class="row">${img('projects-heading', '100%')}</div>
        <div class="row pair">
          <a href="${projects[0]?.url || '#'}">${img('project-1', '49%')}</a>
          <a href="${projects[1]?.url || '#'}">${img('project-2', '49%')}</a>
        </div>
        <div class="row pair">
          <a href="${projects[2]?.url || '#'}">${img('project-3', '49%')}</a>
          <a href="${projects[3]?.url || '#'}">${img('project-4', '49%')}</a>
        </div>
        <div class="row links">
          ${links.map((l, i) => `<a href="${l.url || '#'}">${img(`link-${i + 1}`, '23%')}</a>`).join('')}
        </div>
        <div class="row">${img('footer', '100%')}</div>
      </div>
    </section>
  `;
}

function buildHtml(config) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${config.shortName} — Profile Cards Preview</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: #18181b;
      color: #f4f4f5;
    }
    header {
      max-width: 1840px;
      margin: 0 auto 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .controls { display: flex; gap: 8px; }
    button {
      padding: 8px 14px;
      border-radius: 8px;
      border: 1px solid #3f3f46;
      background: #27272a;
      color: #f4f4f5;
      cursor: pointer;
      font-weight: 600;
    }
    button.active { background: #1fa643; border-color: #1fa643; }
    .grid {
      max-width: 1840px;
      margin: 0 auto;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 896px), 1fr));
      gap: 24px;
      justify-items: center;
    }
    .pane {
      width: 100%;
      max-width: 896px;
      border-radius: 12px;
      overflow: hidden;
    }
    .pane-head {
      display: flex;
      justify-content: space-between;
      padding: 10px 16px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
    }
    .readme { padding: 16px; }
    .row { margin-bottom: 10px; text-align: center; }
    .row:last-child { margin-bottom: 0; }
    .pair { display: flex; justify-content: space-between; gap: 2%; }
    .pair a { width: 49%; display: inline-block; }
    .pair a img { width: 100% !important; }
    .links { display: flex; justify-content: space-between; gap: 2%; }
    .links a { width: 23.5%; display: inline-block; }
    .links a img { width: 100% !important; }
  </style>
</head>
<body>
  <header>
    <div>
      <strong>${config.shortName} (@${config.username})</strong> — Animated SVG Profile Cards Preview (rendered via &lt;img&gt;)
    </div>
    <div class="controls">
      <button id="btn-both" class="active" onclick="setMode('both')">Side by Side</button>
      <button id="btn-light" onclick="setMode('light')">Light Only</button>
      <button id="btn-dark" onclick="setMode('dark')">Dark Only</button>
    </div>
  </header>
  <main class="grid" id="grid">
    ${renderColumn('light', config)}
    ${renderColumn('dark', config)}
  </main>
  <script>
    function setMode(m) {
      const panes = document.querySelectorAll('.pane');
      panes[0].style.display = (m === 'dark') ? 'none' : 'block';
      panes[1].style.display = (m === 'light') ? 'none' : 'block';
      document.querySelectorAll('button').forEach(b => b.classList.remove('active'));
      document.getElementById('btn-' + m).classList.add('active');
    }
  </script>
</body>
</html>`;
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/' || urlPath === '/index.html') {
    const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(buildHtml(config));
    return;
  }

  if (urlPath.startsWith('/cards/') && urlPath.endsWith('.svg')) {
    const file = path.join(CARDS_DIR, path.basename(urlPath));
    if (fs.existsSync(file)) {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
      res.end(fs.readFileSync(file));
      return;
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview server running at http://127.0.0.1:${PORT}/ (from ${ROOT})`);
});
