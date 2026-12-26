// Draws every card (light and dark) into profile/cards/ and writes README.md
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as icons from 'simple-icons';
import subsetFont from 'subset-font';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const require = createRequire(import.meta.url);
const config = JSON.parse(await readFile(here('config.json'), 'utf8'));
const T = Math.min(14, Math.max(10, config.cycleSeconds ?? 12));
const fontFiles = {};
for (const w of [400, 700]) {
  fontFiles[w] = await readFile(require.resolve(`@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`));
}

/* ---------- helpers ---------- */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v) => Math.round(v * 100) / 100;
const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const mix = (a, b, t) => '#' + [1, 3, 5].map((i) =>
  Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)
    .toString(16).padStart(2, '0')).join('');
const rect = (x, y, s, fill, extra = '') =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(s)}" height="${n(s)}" rx="${n(Math.max(1, s * 0.18))}" fill="${fill}"${extra}/>`;
const anim = (cls, delay) => ` class="${cls}" style="animation-delay:${n(delay)}s"`;
const wrap = (text, max) => text.split(/\s+/).reduce((lines, word) => {
  const last = lines.at(-1);
  if (last && `${last} ${word}`.length <= max) lines[lines.length - 1] = `${last} ${word}`;
  else lines.push(word);
  return lines;
}, []);
const niceDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// Shades for the portrait and language grid, ordered from faint to strong against the card
function ramp(p, count) {
  const stops = [...p.squares.slice(1), mix(p.squares[4], p.text, 0.65)];
  return Array.from({ length: count }, (_, i) => {
    const t = (i / (count - 1)) * (stops.length - 1);
    const k = Math.min(Math.floor(t), stops.length - 2);
    return mix(stops[k], stops[k + 1], t - k);
  });
}

/* ---------- card shell ---------- */
// Keyframes all start empty, hold the finished picture, then clear. Base styles are the finished card.
const CSS = `
.pop,.fade,.flip,.drop,.noise,.lit,.late,.draw,.sweep,.fill,.blink{animation-duration:${T}s;animation-iteration-count:infinite;animation-fill-mode:both;transform-box:fill-box;transform-origin:center}
.pop{animation-name:pop}.fade{animation-name:fade}.flip{animation-name:flip}.drop{animation-name:drop}
.noise{animation-name:noise;opacity:0}.lit{animation-name:lit}.late{animation-name:late}.sweep{animation-name:sweep;opacity:0}
.draw{animation-name:draw;stroke-dasharray:1;stroke-dashoffset:0}.fill{animation-name:pop}.blink{animation-name:late}
@keyframes pop{0%{opacity:0;transform:scale(0)}3%{opacity:1;transform:scale(1.18)}5%,89%{opacity:1;transform:scale(1)}93%,100%{opacity:0;transform:scale(0)}}
@keyframes fade{0%{opacity:0;transform:translateY(6px)}4%,89%{opacity:1;transform:translateY(0)}93%,100%{opacity:0;transform:translateY(0)}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}2%{opacity:1;transform:scaleX(.05)}7%,89%{opacity:1;transform:scaleX(1)}93%,100%{opacity:0;transform:scaleX(0)}}
@keyframes drop{0%{opacity:0;transform:translateY(-70px)}4%{opacity:1;transform:translateY(3px)}6%,89%{opacity:1;transform:translateY(0)}93%,100%{opacity:0;transform:translateY(0)}}
@keyframes noise{0%{opacity:0}3%,8%{opacity:1}13%,100%{opacity:0}}
@keyframes lit{0%,9%{opacity:0;transform:scale(.3)}12%{opacity:1;transform:scale(1.15)}14%,90%{opacity:1;transform:scale(1)}94%,100%{opacity:0;transform:scale(1)}}
@keyframes late{0%,12%{opacity:0}16%,89%{opacity:1}93%,100%{opacity:0}}
@keyframes draw{0%{stroke-dashoffset:1;opacity:1}16%,89%{stroke-dashoffset:0;opacity:1}93%,100%{stroke-dashoffset:0;opacity:0}}
@keyframes sweep{0%,30%{opacity:1;transform:translateX(0)}50%{opacity:1;transform:translateX(var(--run))}51%,100%{opacity:0;transform:translateX(var(--run))}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;

async function card({ w, h, p, title, sample }, draw) {
  const used = { 400: '', 700: '' };
  const text = (x, y, str, { size = 20, weight = 400, fill = p.text, anchor = 'start', extra = '' } = {}) => {
    used[weight] += str;
    return `<text x="${n(x)}" y="${n(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" xml:space="preserve"${extra}>${esc(str)}</text>`;
  };
  let body = draw(text);
  if (sample) body += text(w - 20, h - 14, 'Sample data', { size: w < 700 ? 18 : 16, fill: p.muted, anchor: 'end' });
  let faces = '';
  for (const weight of [400, 700]) {
    if (!used[weight]) continue;
    const font = await subsetFont(fontFiles[weight], used[weight], { targetFormat: 'woff2' });
    faces += `@font-face{font-family:'JBM';font-weight:${weight};src:url(data:font/woff2;base64,${font.toString('base64')}) format('woff2')}`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<style>${faces}text{font-family:'JBM',monospace}${CSS}</style>
<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="14" fill="${p.card}" stroke="${p.border}" stroke-width="2"/>
${body}
</svg>
`;
}

/* ---------- data ---------- */
function streaks(days) {
  let best = [], run = [];
  for (const d of days) {
    run = d.count > 0 ? [...run, d] : [];
    if (run.length > best.length) best = run;
  }
  // A day that is not over yet should not break the current streak
  let i = days.length - 1;
  if (days[i]?.count === 0) i--;
  const current = [];
  while (i >= 0 && days[i].count > 0) current.unshift(days[i--]);
  return { best, current };
}

/* ---------- photo ---------- */
function silhouette() {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#fff"/>
  <defs><radialGradient id="g" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#d8d8d8"/><stop offset="1" stop-color="#333"/></radialGradient></defs>
  <ellipse cx="200" cy="160" rx="88" ry="108" fill="url(#g)"/><path d="M40 400C50 310 120 275 200 275s150 35 160 125z" fill="url(#g)"/></svg>`);
}

// Flat artwork: keep the drawing (whatever differs from the background) and leave the rest empty
async function logoArt(file) {
  const flat = await sharp(file).flatten({ background: '#fff' }).png().toBuffer();
  const corner = await sharp(flat).extract({ left: 0, top: 0, width: 1, height: 1 }).greyscale().raw().toBuffer();
  const bg = corner[0] < 128 ? '#000' : '#fff';
  const art = await sharp(flat).trim({ threshold: 40 }).png().toBuffer();
  const px = await sharp(art).resize(40, 40, { fit: 'contain', background: bg }).greyscale().raw().toBuffer();
  const step = px.length / 1600;
  const cells = Array.from({ length: 1600 }, (_, i) => {
    const cover = Math.abs(px[i * step] - (bg === '#000' ? 0 : 255)) / 255;
    return cover < 0.14 ? null : Math.min(1, cover * 1.4);
  });
  // Thin symbols blur at 40x40, so </> is redrawn square by square at the configured spot
  const mark = config.photo.codeMark;
  if (mark) {
    for (let y = mark.y - 1; y <= mark.y + 6; y++) for (let x = mark.x - 1; x <= mark.x + 11; x++) cells[y * 40 + x] = null;
    ['..#...#.#..', '.#....#..#.', '#....#....#', '.#..#....#.', '..#.#...#..'].forEach((line, r) =>
      [...line].forEach((c, i) => { if (c === '#') cells[(mark.y + r) * 40 + mark.x + i] = 1; }));
  }
  return { found: true, logo: true, cells };
}

async function portrait() {
  const file = here(config.photo.file);
  const found = existsSync(file);
  if (found && config.photo.style === 'logo') return logoArt(file);
  let input = found ? await sharp(file).rotate().flatten({ background: '#fff' }).png().toBuffer() : silhouette();
  const crop = config.photo.crop; // { "x": 0-1, "y": 0-1, "size": 0-1 of the shorter side }
  if (found && crop) {
    const { width, height } = await sharp(input).metadata();
    const size = Math.round(Math.min(width, height) * crop.size);
    const clamp = (v, max) => Math.max(0, Math.min(max, Math.round(v)));
    input = await sharp(input).extract({ left: clamp(crop.x * width - size / 2, width - size), top: clamp(crop.y * height - size / 2, height - size), width: size, height: size }).toBuffer();
  }
  const px = await sharp(input).resize(40, 40, { fit: 'cover', position: sharp.strategy.attention }).toColourspace('srgb').removeAlpha().raw().toBuffer();
  const at = (i) => [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];

  // Background colour: median of the top edge and the upper sides
  const edge = [];
  for (let i = 0; i < 40; i++) edge.push(at(i));
  for (let y = 1; y < 24; y++) edge.push(at(y * 40), at(y * 40 + 39));
  const bg = [0, 1, 2].map((c) => edge.map((e) => e[c]).sort((a, b) => a - b)[edge.length >> 1]);
  const isBg = (i) => Math.hypot(...at(i).map((v, c) => v - bg[c])) < config.photo.backgroundTolerance;

  // Only background connected to the border counts, so pale skin or a white collar is not punched out
  const empty = new Set();
  const queue = [];
  for (let i = 0; i < 40; i++) queue.push(i, i * 40, i * 40 + 39);
  while (queue.length) {
    const i = queue.pop();
    if (empty.has(i) || !isBg(i)) continue;
    empty.add(i);
    const x = i % 40, y = (i / 40) | 0;
    if (x > 0) queue.push(i - 1);
    if (x < 39) queue.push(i + 1);
    if (y > 0) queue.push(i - 40);
    if (y < 39) queue.push(i + 40);
  }

  const lum = Array.from({ length: 1600 }, (_, i) => { const [r, g, b] = at(i); return 0.2126 * r + 0.7152 * g + 0.0722 * b; });
  const sorted = lum.filter((_, i) => !empty.has(i)).sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.03)] ?? 0, hi = sorted[Math.floor(sorted.length * 0.97)] ?? 255;
  return { found, cells: lum.map((l, i) => (empty.has(i) ? null : Math.max(0, Math.min(1, (l - lo) / Math.max(1, hi - lo))))) };
}

/* ---------- 5x7 pixel font ---------- */
const FONT = Object.fromEntries(`A:0E11111F111111 B:1E11111E11111E C:0E11101010110E D:1E11111111111E E:1F10101E10101F F:1F10101E101010
G:0E11101713110F H:1111111F111111 I:0E04040404040E J:0702020202120C K:11121418141211 L:1010101010101F M:111B1515111111 N:11111915131111
O:0E11111111110E P:1E11111E101010 Q:0E11111115120D R:1E11111E141211 S:0F10100E01011E T:1F040404040404 U:1111111111110E V:11111111110A04
W:1111111515150A X:11110A040A1111 Y:11110A04040404 Z:1F01020408101F 0:0E11131519110E 1:040C040404040E 2:0E11010204081F 3:1F02040201110E
4:02060A121F0202 5:1F101E0101110E 6:0608101E11110E 7:1F010204080808 8:0E11110E11110E 9:0E11110F01020C -:0000001F000000`
  .split(/\s+/).map((s) => [s[0], s.slice(2).match(/../g).map((h) => parseInt(h, 16))]));
FONT[' '] = [0, 0, 0, 0, 0, 0, 0];

/* ---------- cards ---------- */
const photo = await portrait();

const header = (p, mode) => card({ w: 1280, h: 420, p, title: `${config.name}, ${config.role}, ${config.location}` }, (text) => {
  const shades = ramp(p, 7);
  const diagonals = Array.from({ length: 79 }, () => '');
  photo.cells.forEach((light, i) => {
    const x = i % 40, y = (i / 40) | 0;
    // Light mode paints shadows strongest; dark mode paints highlights strongest
    // A logo stays strong where it is drawn, in both modes
    const strength = photo.logo ? light * 5 : (mode === 'light' ? 1 - light : light) * 6;
    const fill = light === null ? p.squares[0] : shades[Math.round(strength)];
    diagonals[x + y] += rect(40 + x * 9, 30 + y * 9, 7.6, fill);
  });
  let out = diagonals.map((g, i) => `<g${anim('fade', i * 0.022)}>${g}</g>`).join('');
  if (!photo.found) out += text(220, 408, 'Add profile/photo.jpg', { size: 14, fill: p.muted, anchor: 'middle' });

  const name = [...config.name.toUpperCase()].map((c) => (FONT[c] ? c : ' '));
  const cols = name.length * 6 + 3, rows = 11;
  const pitch = Math.min(800 / cols, 25), size = pitch * 0.82;
  const x0 = 440 + (800 - cols * pitch) / 2, y0 = 34;
  const on = new Set();
  name.forEach((c, li) => FONT[c].forEach((bits, r) => {
    for (let b = 0; b < 5; b++) if (bits & (16 >> b)) on.add(`${2 + li * 6 + b},${2 + r}`);
  }));
  const rand = seeded(7);
  let base = '', noise = '', clip = '';
  const columns = Array.from({ length: cols }, () => '');
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const x = x0 + c * pitch, y = y0 + r * pitch;
    base += rect(x, y, size, p.squares[0]);
    const level = Math.floor(rand() * 5);
    if (level) noise += rect(x, y, size, p.squares[level], anim('noise', rand() * 0.5));
    if (on.has(`${c},${r}`)) {
      columns[c] += rect(x, y, size, p.squares[3], anim('lit', c * 0.055 + r * 0.02));
      clip += rect(x, y, size, '#000');
    }
  }
  const run = cols * pitch + 160;
  out += base + noise + columns.join('') +
    `<defs><clipPath id="name">${clip}</clipPath><linearGradient id="shine"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
<g clip-path="url(#name)"><rect x="${n(x0 - 150)}" y="${y0}" width="140" height="${n(rows * pitch)}" fill="url(#shine)" class="sweep" style="--run:${n(run)}px"/></g>`;
  const mid = 840;
  out += `<g${anim('fade', 1.6)}>${text(mid, 348, config.role, { size: Math.min(28, Math.floor(780 / (config.role.length * 0.6))), weight: 700, anchor: 'middle' })}</g>`;
  out += `<g${anim('fade', 1.9)}>${text(mid, 387, config.location, { size: 22, fill: p.muted, anchor: 'middle' })}</g>`;
  return out;
});

const about = (p) => {
  const row = 56, h = 92 + config.about.length * row;
  return card({ w: 1280, h, p, title: `git log: ${config.about.map((a) => `${a.message} (${a.date})`).join('; ')}` }, (text) => {
    const x = 60, first = 92, last = first + (config.about.length - 1) * row;
    let out = text(40, 44, '$ git log --graph', { size: 20, fill: p.muted });
    out += `<path d="M${x} ${first}V${last}" stroke="${p.squares[2]}" stroke-width="4" fill="none" pathLength="1" class="draw"/>`;
    config.about.forEach((a, i) => {
      const y = first + i * row, delay = i * 0.38;
      const hash = createHash('sha1').update(a.message).digest('hex').slice(0, 7);
      const head = i === 0 ? '(HEAD -> main) ' : '';
      const size = Math.min(24, Math.floor(860 / ((head.length + a.message.length) * 0.6)));
      out += rect(x - 9, y - 9, 18, p.squares[i === 0 ? 4 : 3], anim('pop', delay));
      out += `<g${anim('fade', delay)}>${text(96, y + 8, hash, { fill: p.squares[3], size: 22 })}`;
      if (head) out += text(216, y + 8, head.trim(), { size, weight: 700, fill: p.squares[3] });
      out += text(216 + head.length * size * 0.6, y + 8, a.message, { size });
      out += text(1240, y + 8, a.date, { size: 20, fill: p.muted, anchor: 'end' }) + '</g>';
    });
    return out;
  });
};

const ICON_ALIAS = { c: 'siC', 'c++': 'siCplusplus', python: 'siPython', html: 'siHtml5', css: 'siCss', js: 'siJavascript', github: 'siGithub', gmail: 'siGmail', codeforces: 'siCodeforces', leetcode: 'siLeetcode', luau: 'siLuau' };
const LANGUAGE_COLOURS = { HTML: '#e34c26', CSS: '#663399', JS: '#f1e05a', JavaScript: '#f1e05a', 'C++': '#f34b7d', C: '#555555', Python: '#3572A5', Luau: '#00A2FF' };
function logo(name, x, y, size, colour) {
  const key = name.toLowerCase();
  const icon = icons[ICON_ALIAS[key] ?? `si${key[0].toUpperCase()}${key.slice(1)}`];
  const at = `transform="translate(${n(x)} ${n(y)}) scale(${n(size / 24)})"`;
  if (icon) return `<path ${at} d="${icon.path}" fill="${colour}"/>`;
  const line = {
    sql: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.700 3.600 3 8 3s8-1.300 8-3V5M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3"/>',
    linkedin: '<rect x="2" y="2" width="20" height="20" rx="3"/><path d="M7 10v7M7 7v.01M11 17v-7M11 13c0-4 6-4 6 0v4"/>',
    email: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="m3 7 9 7 9-7"/>',
    codechef: '<path d="M4 10c0-3 3-5 8-5s8 2 8 5-3 5-8 5-8-2-8-5Z"/><path d="M4 10v5c0 3 3 5 8 5s8-2 8-5v-5M8 20v2m8-2v2"/>',
    takeuforward: '<path d="m8 5-6 7 6 7M16 5l6 7-6 7M10 21l4-18"/>',
  }[key] ?? '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>';
  return `<g ${at} fill="none" stroke="${colour}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${line}</g>`;
}

const stack = (p) => {
  const tile = 134, gap = 18, rows = Math.ceil(config.stack.length / 8);
  const h = 80 + rows * (tile + gap) + 10;
  return card({ w: 1280, h, p, title: `Stack: ${config.stack.join(', ')}` }, (text) => {
    let out = text(40, 48, 'Stack', { size: 26, weight: 700 });
    config.stack.forEach((name, i) => {
      const inRow = Math.min(8, config.stack.length - Math.floor(i / 8) * 8);
      const x = (1280 - inRow * tile - (inRow - 1) * gap) / 2 + (i % 8) * (tile + gap);
      const y = 72 + Math.floor(i / 8) * (tile + gap);
      out += `<g${anim('flip', i * 0.22)}>${rect(x, y, tile, p.squares[0])}${logo(name, x + tile / 2 - 30, y + 22, 60, p.squares[3])}${text(x + tile / 2, y + 114, name, { size: 20, weight: 700, anchor: 'middle' })}</g>`;
    });
    return out;
  });
};

const stats = (p, data) => {
  const items = [['commits', data.commits], ['PRs', data.pullRequests], ['issues', data.issues], ['stars', data.stars], ['repos', data.repos]];
  const max = Math.max(1, ...items.map(([, v]) => v));
  return card({ w: 630, h: 440, p, sample: data.sample, title: `Stats: ${items.map(([k, v]) => `${v} ${k}`).join(', ')}` }, (text) => {
    let out = text(30, 50, 'Stats', { size: 30, weight: 700 }) + text(600, 50, 'commits: past year', { size: 18, fill: p.muted, anchor: 'end' });
    items.forEach(([label, value], i) => {
      const cx = 75 + i * 120;
      const blocks = value > 0 ? Math.max(1, Math.round((Math.log(value + 1) / Math.log(max + 1)) * 9)) : 0;
      for (let b = 0; b < Math.max(blocks, 1); b++) {
        const y = 356 - b * 29;
        const fill = blocks ? p.squares[Math.min(4, 1 + Math.floor((b / 9) * 4))] : p.squares[0];
        out += `<rect x="${cx - 32}" y="${y}" width="64" height="25" rx="5" fill="${fill}"${anim('drop', i * 0.18 + b * 0.09)}/>`;
      }
      out += `<g${anim('fade', 1.2 + i * 0.18)}>${text(cx, 356 - Math.max(blocks, 1) * 29 + 14, value.toLocaleString('en-US'), { size: 28, weight: 700, anchor: 'middle' })}</g>`;
      out += text(cx, 408, label, { size: 20, fill: p.muted, anchor: 'middle' });
    });
    return out;
  });
};

const platformCard = (p, { platform, handle, icon, metrics, detail }) => {
  const max = Math.max(1, ...metrics.map((item) => Number.isFinite(item.barMax) ? item.barMax : (Number.isFinite(item.value) ? item.value : 0)));
  return card({ w: 630, h: 360, p, title: `${platform} profile: ${handle}; ${metrics.map((item) => `${item.label} ${item.value ?? '—'}`).join(', ')}` }, (text) => {
    let out = `<g>${logo(icon, 30, 22, 34, p.squares[3])}</g>`;
    out += text(82, 52, platform, { size: 29, weight: 700 });
    out += text(600, 48, `@${handle}`, { size: 17, fill: p.muted, anchor: 'end' });

    const columns = metrics.length;
    const usable = 560;
    const col = usable / columns;
    metrics.forEach((item, i) => {
      const cx = 35 + col * i + col / 2;
      const value = item.value == null ? '—' : Number(item.value).toLocaleString('en-US');
      const numeric = Number.isFinite(item.value) ? item.value : 0;
      const barMax = Number.isFinite(item.barMax) ? item.barMax : max;
      const blocks = numeric > 0 ? Math.max(1, Math.min(7, Math.round((Math.log(numeric + 1) / Math.log(barMax + 1)) * 7))) : 0;
      for (let b = 0; b < 7; b++) {
        const width = Math.min(48, col - 14);
        const y = 224 - b * 19;
        const fill = b < blocks ? p.squares[Math.min(4, 1 + Math.floor((b / 6) * 4))] : p.squares[0];
        out += `<rect x="${n(cx - width / 2)}" y="${y}" width="${n(width)}" height="15" rx="4" fill="${fill}"${anim('drop', i * 0.18 + b * 0.07)}/>`;
      }
      out += `<g${anim('fade', 0.5 + i * 0.2)}>${text(cx, 95, value, { size: 27, weight: 700, anchor: 'middle' })}</g>`;
      out += text(cx, 260, item.label, { size: 17, fill: p.muted, anchor: 'middle' });
    });

    if (detail) out += text(35, 315, detail, { size: 16, fill: p.muted });
    return out;
  });
};

const codeforcesCard = (p, data) => {
  const cf = data.codeforces;
  const rank = cf.rank && cf.rank !== 'Unrated' ? cf.rank : 'Unrated';
  const maxRank = cf.maxRank && cf.maxRank !== 'Unrated' ? cf.maxRank : 'Unrated';
  return platformCard(p, {
    platform: 'Codeforces', handle: cf.username, icon: 'codeforces',
    metrics: [
      { label: 'rating', value: cf.rating },
      { label: 'max rating', value: cf.maxRating },
      { label: 'solved', value: cf.solvedProblems },
    ],
    detail: `Rank: ${rank}  ·  Peak rank: ${maxRank}`,
  });
};

const leetcodeCard = (p, data) => {
  const lc = data.leetcode;
  const cPlusPlus = (lc.languages ?? []).find((item) => item.name.toLowerCase() === 'c++')?.solved ?? null;
  const python = (lc.languages ?? []).find((item) => item.name.toLowerCase().includes('python'))?.solved ?? null;
  const hasDifficultyStats = [lc.solved, lc.easy, lc.medium, lc.hard].every(Number.isFinite);
  const detail = hasDifficultyStats
    ? `Total: ${lc.solved}  ·  Easy: ${lc.easy}  ·  Medium: ${lc.medium}  ·  Hard: ${lc.hard}`
    : 'Total and difficulty breakdown refresh automatically from LeetCode.';
  return platformCard(p, {
    platform: 'LeetCode', handle: lc.username, icon: 'leetcode',
    metrics: [
      { label: 'C++ solved', value: cPlusPlus, barMax: 100 },
      { label: 'Python solved', value: python, barMax: 20 },
      { label: 'global rank', value: lc.ranking, barMax: 3000000 },
    ],
    detail,
  });
};

function shares(languages) {
  let list = languages.filter((l) => l.size > 0);
  if (list.length > 6) list = [...list.slice(0, 5), { name: 'Other', size: list.slice(5).reduce((a, l) => a + l.size, 0) }];
  const total = list.reduce((a, l) => a + l.size, 0);
  // Largest remainder, so the squares always add up to 100
  const out = list.map((l) => ({ name: l.name, exact: (l.size / total) * 100 }));
  out.forEach((l) => (l.squares = Math.floor(l.exact)));
  const left = out.length ? 100 - out.reduce((a, l) => a + l.squares, 0) : 0;
  [...out].sort((a, b) => (b.exact % 1) - (a.exact % 1)).slice(0, left).forEach((l) => l.squares++);
  return out;
}

const languages = (p, data) => {
  const list = shares(data.languages);
  const shades = ramp(p, 6);
  const colours = [3, 1, 5, 2, 4, 0].map((i) => shades[i]);
  const pct = (l) => (l.exact < 1 ? '<1%' : `${Math.round(l.exact)}%`);
  return card({ w: 630, h: 440, p, sample: data.sample, title: list.length ? `Languages: ${list.map((l) => `${l.name} ${pct(l)}`).join(', ')}` : 'Languages: none yet' }, (text) => {
    let out = text(30, 50, 'Languages', { size: 30, weight: 700 });
    const owners = list.flatMap((l, i) => Array(l.squares).fill(i));
    for (let i = 0; i < 100; i++) {
      const x = 30 + (i % 10) * 32, y = 78 + Math.floor(i / 10) * 32;
      out += rect(x, y, 27, p.squares[0]);
      if (owners.length) out += rect(x, y, 27, colours[owners[i]], anim('fill', i * 0.028));
    }
    list.forEach((l, i) => {
      const y = 100 + i * 52;
      out += `<g${anim('fade', 0.4 + i * 0.3)}>${rect(375, y - 17, 20, colours[i])}${text(408, y, l.name.slice(0, 16), { size: 20 })}${text(408, y + 23, pct(l), { size: 18, fill: p.muted })}</g>`;
    });
    if (!list.length) out += text(375, 100, 'No code yet', { size: 20, fill: p.muted });
    return out;
  });
};

const streak = (p, data) => {
  const { best, current } = streaks(data.days ?? []);
  const currentCount = data.currentStreak ?? current.length;
  const bestCount = data.longestStreak ?? best.length;
  const range = (run) => (run.length ? `${niceDate(run[0].date)} to ${niceDate(run.at(-1).date)}` : 'updated on the next daily sync');
  const dayLabel = (count) => `${count} ${count === 1 ? 'day' : 'days'}`;
  const hasCalendar = (data.days ?? []).length > 0;
  return card({ w: 1280, h: 350, p, title: `${data.totalContributions} contributions in the past year, current streak ${dayLabel(currentCount)}, longest streak ${dayLabel(bestCount)}` }, (text) => {
    let out = text(36, 46, 'Contributions in the past year', { size: 24, weight: 700 });
    if (hasCalendar) {
      const weeks = [];
      for (const day of data.days) {
        if (!weeks.length || day.weekday === 0) weeks.push([]);
        weeks.at(-1).push(day);
      }
      const pitch = Math.min(18, 954 / weeks.length), size = pitch - 3;
      const inBest = new Map(best.map((day, i) => [day.date, i]));
      const step = Math.min(0.25, 3 / Math.max(1, best.length));
      let lit = '', month = '', lastLabel = -3;
      weeks.forEach((week, w) => {
        const x = 36 + w * pitch;
        const m = new Date(`${week[0].date}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
        if (m !== month && w - lastLabel >= 3 && w < weeks.length - 1) { out += text(x, 84, m, { size: 14, fill: p.muted }); lastLabel = w; }
        month = m;
        let column = '';
        for (const day of week) {
          const y = 98 + day.weekday * pitch;
          column += rect(x, y, size, p.squares[day.level]);
          if (inBest.has(day.date)) lit += rect(x, y, size, p.squares[4], ` stroke="${p.text}" stroke-width="1.5"${anim('lit', 0.5 + inBest.get(day.date) * step)}`);
        }
        out += `<g${anim('fade', w * 0.022)}>${column}</g>`;
      });
      out += lit + text(36, 262, 'Outlined: longest streak', { size: 16, fill: p.muted });
    } else {
      out += text(50, 150, 'Contribution calendar will appear after the first automatic sync.', { size: 20, fill: p.muted });
      out += text(50, 185, 'The daily workflow fetches the full GitHub contribution history.', { size: 16, fill: p.muted });
    }

    const totalDates = hasCalendar ? `${niceDate(data.days[0].date)} to ${niceDate(data.days.at(-1).date)}` : 'last 365 days';
    const currentDates = hasCalendar ? range(current) : 'live GitHub streak';
    const bestDates = hasCalendar ? range(best) : 'live GitHub streak';
    [
      [data.totalContributions.toLocaleString('en-US'), 'total contributions', totalDates],
      [dayLabel(currentCount), 'current streak', currentDates],
      [dayLabel(bestCount), 'longest streak', bestDates],
    ].forEach(([value, label, dates], i) => {
      const y = 70 + i * 92;
      out += `<g${anim('fade', 0.8 + i * 0.4)}>${text(1020, y, value, { size: 34, weight: 700, fill: p.squares[3] })}${text(1020, y + 24, label, { size: 17 })}${text(1020, y + 46, dates, { size: 13, fill: p.muted })}</g>`;
    });
    return out;
  });
};

const projectsHeading = (p) => card({ w: 1280, h: 100, p, title: 'Projects' }, (text) => {
  let out = text(40, 62, 'Projects', { size: 32, weight: 700 });
  for (let i = 0; i < 40; i++) out += rect(230 + i * 25.4, 40, 20, p.squares[Math.min(4, Math.floor(i / 8))], anim('pop', i * 0.04));
  return out;
});

const project = (p, item, data) => {
  const repo = data.repoList.find((r) => r.name.toLowerCase() === (item.repo || item.name).toLowerCase());
  const description = item.description || repo?.description || '';
  const language = item.language || repo?.language || '';
  return card({ w: 630, h: 300, p, title: `${item.name}: ${description}` }, (text) => {
    let out = `<g${anim('fade', 0.1)}>${text(30, 58, item.name, { size: Math.min(30, Math.floor(530 / (item.name.length * 0.6))), weight: 700 })}</g>`;
    for (let i = 0; i < 4; i++) out += rect(568 + (i % 2) * 18, 30 + Math.floor(i / 2) * 18, 14, p.squares[i + 1], anim('pop', i * 0.15));
    wrap(description, 47).slice(0, 4).forEach((line, i) => {
      out += `<g${anim('fade', 0.4 + i * 0.18)}>${text(30, 108 + i * 30, line, { size: 20, fill: p.muted })}</g>`;
    });
    let x = 30;
    language.split(',').map((l) => l.trim()).filter(Boolean).forEach((name, i) => {
      const colour = LANGUAGE_COLOURS[name] ?? (name === repo?.language && repo.color) ?? p.squares[3];
      out += `<g${anim('fade', 1.1 + i * 0.12)}>${rect(x, 206, 18, colour || p.squares[3])}${text(x + 28, 222, name, { size: 18 })}</g>`;
      x += 28 + name.length * 11 + 26;
    });
    x = 30;
    item.tags.forEach((tag, i) => {
      const width = tag.length * 10.2 + 24;
      if (x + width > 600) return;
      out += `<g${anim('pop', 1.3 + i * 0.15)}><rect x="${n(x)}" y="244" width="${n(width)}" height="32" rx="5" fill="${p.squares[0]}"/>${text(x + width / 2, 266, tag, { size: 17, anchor: 'middle' })}</g>`;
      x += width + 12;
    });
    return out;
  });
};

const link = (p, item) => card({ w: 300, h: 90, p, title: item.label }, (text) => {
  const icon = item.url.startsWith('mailto:') ? 'email' : item.icon;
  const width = 36 + 16 + item.label.length * 16.8, x = (300 - width) / 2;
  let out = `<g${anim('flip', 0.1)}>${logo(icon, x, 27, 36, p.squares[3])}</g>`;
  out += `<g${anim('fade', 0.35)}>${text(x + 52, 55, item.label, { size: 28, weight: 700 })}</g>`;
  for (let i = 0; i < 16; i++) out += rect(62 + i * 11.2, 74, 8, p.squares[1 + (i % 4)], anim('pop', 0.5 + i * 0.05));
  return out;
});

const footer = (p, data) => {
  const synced = new Date(data.updatedAt).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
  });
  return card({ w: 1280, h: 190, p, title: `Profile statistics last synced ${synced} IST` }, (text) => {
    let out = `<g${anim('fade', 0)}>${text(56, 54, '$ profile:update --daily', { size: 26, weight: 700 })}</g>`;
    for (let i = 0; i < 48; i++) {
      const x = 56 + i * 24.4;
      out += rect(x, 82, 20, p.squares[0]) + rect(x, 82, 20, p.squares[i > 43 ? 4 : 3], anim('fill', 0.4 + i * 0.045));
    }
    out += `<g class="blink" style="animation-delay:1.4s">${text(56, 150, `Updated daily · Last sync: ${synced} IST`, { size: 22, fill: p.muted })}</g>`;
    return out;
  });
};

/* ---------- write everything ---------- */
const dataFile = here('data/github.json');
if (!existsSync(dataFile)) throw new Error('Live profile data is missing. Run npm run fetch before rendering.');
const data = JSON.parse(await readFile(dataFile, 'utf8'));
if (!data.updatedAt || !data.codeforces || !data.leetcode) throw new Error('Profile snapshot is incomplete. Run npm run fetch again.');

const cardsDir = here('cards/');
await rm(cardsDir, { recursive: true, force: true });
await mkdir(cardsDir, { recursive: true });

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const jobs = [
  ['header', header], ['about', about], ['stack', stack],
  ['stats', (p) => stats(p, data)], ['languages', (p) => languages(p, data)],
  ['codeforces', (p) => codeforcesCard(p, data)], ['leetcode', (p) => leetcodeCard(p, data)],
  ['streak', (p) => streak(p, data)], ['projects', projectsHeading],
  ...config.projects.map((item) => [`project-${slug(item.name)}`, (p) => project(p, item, data)]),
  ...config.links.map((item) => [`link-${slug(item.label)}`, (p) => link(p, item)]),
  ['footer', (p) => footer(p, data)],
];
for (const [name, draw] of jobs) {
  for (const mode of ['light', 'dark']) await writeFile(`${cardsDir}${name}-${mode}.svg`, await draw(config.colours[mode], mode));
}

const picture = (name, width, alt, url) => {
  const img = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`;
  return url ? `<a href="${esc(url)}">${img}</a>` : img;
};
const block = (...items) => `<p align="center">\n${items.join('\n')}\n</p>`;
const inGroups = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
const { current, best } = streaks(data.days ?? []);
const currentCount = data.currentStreak ?? current.length;
const bestCount = data.longestStreak ?? best.length;
const langText = shares(data.languages ?? []).map((l) => `${l.name} ${Math.round(l.exact)}%`).join(', ') || 'none yet';
const leetcodeCpp = data.leetcode.languages?.find((item) => item.name.toLowerCase() === 'c++')?.solved ?? '—';
const leetcodePython = data.leetcode.languages?.find((item) => item.name.toLowerCase().includes('python'))?.solved ?? '—';
const leetcodeRank = data.leetcode.ranking == null ? '—' : Number(data.leetcode.ranking).toLocaleString('en-US');

const readme = [
  block(picture('header', '100%', `${config.name}: ${config.role}, ${config.location}`)),
  block(picture('about', '100%', `About me: ${config.about.map((a) => `${a.message} (${a.date})`).join('; ')}`)),
  block(picture('stack', '100%', `Stack: ${config.stack.join(', ')}`)),
  block(
    picture('stats', '49%', `GitHub stats: ${data.commits} commits in the past year, ${data.pullRequests} pull requests, ${data.issues} issues, ${data.stars} stars, ${data.repos} repos`),
    picture('languages', '49%', `GitHub languages: ${langText}`),
  ),
  block(
    picture('codeforces', '49%', `Codeforces ${data.codeforces.username}: rating ${data.codeforces.rating}, max rating ${data.codeforces.maxRating}, ${data.codeforces.solvedProblems} solved`),
    picture('leetcode', '49%', `LeetCode ${data.leetcode.username}: C++ ${leetcodeCpp}, Python ${leetcodePython}, rank ${leetcodeRank}`),
  ),
  block(picture('streak', '100%', `${data.totalContributions} contributions in the past year. Current streak ${currentCount} days, longest ${bestCount} days`)),
  block(picture('projects', '100%', 'Projects')),
  ...inGroups(config.projects, 2).map((pair) => block(...pair.map((i) => picture(`project-${slug(i.name)}`, '49%', `${i.name}: ${i.description}`, i.url)))),
  ...inGroups(config.links, 5).map((group) => block(...group.map((i) => picture(`link-${slug(i.label)}`, '18.8%', i.label, i.url)))),
  block(picture('footer', '100%', `Profile statistics last synced ${new Date(data.updatedAt).toISOString()}; refreshed daily via GitHub Actions`)),
].join('\n\n');
await writeFile(here('../README.md'), readme + '\n');
console.log(`Wrote ${jobs.length * 2} profile cards and README.md from live profile data.${photo.found ? '' : ' (no photo yet: placeholder portrait)'}`);
