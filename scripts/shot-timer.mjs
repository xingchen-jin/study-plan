import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 所有测试产物（浏览器配置、截图、临时 JSON 等）统一放到项目上一级的 Temp 文件夹
const ROOT = process.env.STUDY_PLAN_TMP || path.resolve(PROJECT_ROOT, '..', 'Temp');
fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  userDataDir: path.join(ROOT, '.shot-' + Date.now()),
  args: ['--no-first-run', '--disable-gpu', '--hide-scrollbars']
});
const page = await browser.newPage();
await page.setViewport({ width: 1180, height: 900 });
await page.goto('http://localhost:5183/seed.html', { waitUntil: 'networkidle2' });
await sleep(900);
await page.goto('http://localhost:5183/#/today', { waitUntil: 'networkidle2' });
await page.reload({ waitUntil: 'networkidle2' });
await sleep(1000);
await page.evaluate(() => {
  const row = [...document.querySelectorAll('.item-row')].find((e) => e.textContent.includes('听力精听'));
  row?.querySelector('.item-main')?.click();
});
await sleep(500);
await page.evaluate(() => {
  [...document.querySelectorAll('.modal button')].find((b) => b.textContent.includes('开始番茄'))?.click();
});
await sleep(1200);
const size = await page.evaluate(() => {
  const el = document.querySelector('.timer-clock');
  return el ? { fs: getComputedStyle(el).fontSize, t: el.textContent, modals: document.querySelectorAll('.modal').length } : null;
});
console.log('timer', JSON.stringify(size));
await page.screenshot({ path: path.join(ROOT, '.shots', 'v3-sheet-timer.png') });

// 移动端
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await sleep(500);
await page.screenshot({ path: path.join(ROOT, '.shots', 'v3-sheet-timer-m.png') });
await browser.close();
