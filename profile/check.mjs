// Every card must parse, be self-contained, and be referenced by the README.
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import sharp from 'sharp';

const dir = new URL('cards/', import.meta.url);
const dataFile = new URL('data/github.json', import.meta.url);
const configFile = new URL('config.json', import.meta.url);
const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
if (!existsSync(dataFile)) throw new Error('Live profile data snapshot is missing.');
const data = JSON.parse(await readFile(dataFile, 'utf8'));
const config = JSON.parse(await readFile(configFile, 'utf8'));
const expectedLinks = ['LinkedIn', 'LeetCode', 'Codeforces', 'CodeChef', 'takeUforward'];
if (JSON.stringify(config.links.map((item) => item.label)) !== JSON.stringify(expectedLinks)) {
  throw new Error(`Social links must be exactly: ${expectedLinks.join(', ')}`);
}
for (const item of config.links) {
  if (!item.url || !item.icon) throw new Error(`Incomplete social link configuration: ${item.label}`);
  if (!readme.includes(item.url)) throw new Error(`Social link missing from README: ${item.label}`);
}
if (!data.updatedAt || !data.codeforces?.username || !data.leetcode?.username) {
  throw new Error('The profile data snapshot is incomplete.');
}

const files = (await readdir(dir)).filter((file) => file.endsWith('.svg'));
let bad = 0;
for (const file of files) {
  const svg = await readFile(new URL(file, dir));
  const source = svg.toString();
  const problems = [];
  try { await sharp(svg).png().toBuffer(); } catch (error) { problems.push(error.message); }
  if (/<script|<a[\s>]|:hover|\son\w+=|href="http|url\(["']?http/i.test(source)) problems.push('script, link, hover or outside file');
  if (/NaN|undefined|Infinity/.test(source.replace(/base64,[^)]*/g, ''))) problems.push('bad value');
  if (!readme.includes(file)) problems.push('not used in README');
  if (problems.length) { bad++; console.log(file, problems.join('; ')); }
}
console.log(`${files.length - bad}/${files.length} cards OK`);
process.exit(bad || !files.length ? 1 : 0);
