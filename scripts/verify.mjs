import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 所有测试产物（浏览器配置、截图、临时 JSON 等）统一放到项目上一级的 Temp 文件夹
const ROOT = process.env.STUDY_PLAN_TMP || path.resolve(PROJECT_ROOT, '..', 'Temp');
fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:5183';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: `${ROOT}/.vprof-` + Date.now(),
  args: ['--no-first-run', '--disable-gpu']
});
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 1000 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)); });
await page.goto(BASE + '/', { waitUntil: 'networkidle2' });
await new Promise(r => setTimeout(r, 1200));
const n = await page.evaluate(() => document.getElementById('root').children.length);
const txt = await page.evaluate(() => document.querySelector('.main')?.textContent?.slice(0, 120) || 'EMPTY');
console.log('root children:', n);
console.log('main text:', txt.replace(/\s+/g, ' '));
console.log('errors:', errs.length ? errs.join(' | ') : 'none');
await page.screenshot({ path: `${ROOT}/.shots/v-fresh.png` });
await browser.close();
