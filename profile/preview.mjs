// Local preview: the README at GitHub's width, light and dark
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const port = process.env.PORT || 4173;

async function page() {
  const readme = await readFile(new URL('README.md', root), 'utf8');
  const themed = (mode) => readme
    .replace(/<source[^>]*>/g, '')
    .replace(/-light\.svg/g, `-${mode}.svg`);
  return `<!doctype html><meta charset="utf-8"><title>Profile preview</title>
<style>body{margin:0;font:14px system-ui}section{padding:24px 0}.w{width:846px;max-width:94vw;margin:auto}
.dark{background:#0d1117;color:#e6edf3}.light{background:#fff;color:#1f2328}p{line-height:0;margin:0 0 16px}img{max-width:100%}</style>
${['light', 'dark'].map((m) => `<section class="${m}"><div class="w"><h2>${m}</h2>${themed(m)}</div></section>`).join('')}`;
}

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  try {
    if (path === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(await page());
    if (!/^\/profile\/cards\/[\w-]+\.svg$/.test(path)) throw new Error('not found');
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(await readFile(new URL(`.${path}`, root)));
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`Preview: http://localhost:${port}`));
