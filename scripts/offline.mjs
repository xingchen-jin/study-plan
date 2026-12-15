import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 所有测试产物（浏览器配置、截图、临时 JSON 等）统一放到项目上一级的 Temp 文件夹
const ROOT = process.env.STUDY_PLAN_TMP || path.resolve(PROJECT_ROOT, '..', 'Temp');
fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:4183';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (n, ok, extra = '') => { results.push(ok); console.log((ok ? 'PASS · ' : 'FAIL · ') + n + (extra ? ' · ' + extra : '')); };

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: `${ROOT}/.off-` + Date.now(),
  args: ['--no-first-run', '--disable-gpu']
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));

await page.goto(BASE + '/', { waitUntil: 'networkidle2' });
await page.evaluate(async () => {
  const now = Date.now();
  const data = {
    version: 2,
    nodes: [{ id: 's1', parentId: null, name: '离线测试', color: '#4a6fa5', icon: '📘', createdAt: now, childKind: 'item' }],
    items: [{ id: 'i1', setId: 's1', title: '离线也能看到的目标', content: '', scope: 'daily', dueDate: null, mode: 'timer', targetMinutes: 25, pomoMinutes: 0, tasks: [], order: 0, createdAt: now }],
    records: [],
    settings: { theme: 'office', mode: 'light', focusMinutes: 25, breakMinutes: 5, sound: true, notify: true, showCreatedAt: true },
    timer: null
  };
  await new Promise((res) => {
    const r = indexedDB.open('study-plan-db', 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv');
    };
    r.onsuccess = () => {
      const tx = r.result.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(data, 'app-data');
      tx.oncomplete = res;
    };
  });
  localStorage.setItem('app-data', JSON.stringify(data));
});
await page.reload({ waitUntil: 'networkidle2' });

// 等待 SW 安装并接管
await sleep(2500);
const swReady = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  return !!reg;
});
check('Service Worker 已注册', swReady);

await page.reload({ waitUntil: 'networkidle2' });
await sleep(1500);
const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
check('SW 已接管页面', controlled);

const manifest = await page.evaluate(async () => {
  const res = await fetch('./manifest.webmanifest');
  const j = await res.json();
  return { name: j.name, icons: j.icons?.length || 0, display: j.display };
});
check('manifest 可读取', manifest.icons > 0, JSON.stringify(manifest));

// 断网后重新打开
await page.setOfflineMode(true);
await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
await sleep(1800);
const offlineText = await page.evaluate(() => document.body.textContent?.replace(/\s+/g, ' ').slice(0, 400) || '');
const rootKids = await page.evaluate(() => document.getElementById('root')?.children.length || 0);
check('断网后页面仍能打开', rootKids > 0, offlineText);
check('断网后数据还在', offlineText.includes('离线也能看到的目标'), offlineText.slice(0, 60));

await page.setOfflineMode(false);
check('无控制台异常', errs.length === 0, errs.join(' | '));
await page.screenshot({ path: `${ROOT}/.shots/i-offline.png` });
await browser.close();
const failed = results.filter((x) => !x).length;
console.log(`\n结果：${results.length - failed} 通过 / ${failed} 失败`);
process.exit(failed ? 1 : 0);
