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
const OUT = path.join(ROOT, '.shots');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: path.join(ROOT, '.shots-prof-' + Date.now()),
  args: ['--no-first-run', '--disable-gpu', '--hide-scrollbars']
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200));
});
await page.setViewport({ width: 1320, height: 900 });

const shot = async (n) => {
  await sleep(400);
  await page.screenshot({ path: path.join(OUT, n + '.png') });
  console.log('shot', n);
};

await page.goto(`${BASE}/seed.html`, { waitUntil: 'networkidle2' });
await sleep(1000);
await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
await sleep(900);
await shot('n1-today');

await page.goto(`${BASE}/#/plans`, { waitUntil: 'networkidle2' });
await sleep(800);
await shot('n2-plans');

// 进入「专业课」查看混合层级（子集合）
await page.evaluate(() => {
  [...document.querySelectorAll('.tile')].find((e) => e.textContent.includes('专业课'))?.click();
});
await sleep(700);
await shot('n3-collection');

// 进入「每日英语」查看目标列表
await page.evaluate(() => {
  [...document.querySelectorAll('.crumbs button')].find((e) => e.textContent.trim() === '全部')?.click();
});
await sleep(600);
await page.evaluate(() => {
  [...document.querySelectorAll('.tile')].find((e) => e.textContent.includes('每日英语'))?.click();
});
await sleep(700);
await shot('n4-items');

// 新建目标弹窗（看时间维度四选一）
await page.evaluate(() => {
  [...document.querySelectorAll('.toolbar button')].find((e) => e.textContent.includes('新建目标'))?.click();
});
await sleep(600);
await shot('n5-item-editor');
await page.evaluate(() => {
  [...document.querySelectorAll('.modal button')].find((e) => e.textContent.trim() === '取消')?.click();
});
await sleep(400);

// 详情 + 计时
await page.evaluate(() => {
  [...document.querySelectorAll('.item-row')].find((e) => e.textContent.includes('听力精听'))?.querySelector('.btn-primary')?.click();
});
await sleep(1200);
await shot('n6-timer');

await page.goto(`${BASE}/#/stats`, { waitUntil: 'networkidle2' });
await sleep(1000);
await shot('n7-stats');

await browser.close();
