import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMP_ROOT = process.env.STUDY_PLAN_TMP || path.resolve(PROJECT_ROOT, '..', 'Temp');
fs.mkdirSync(TEMP_ROOT, { recursive: true });

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://localhost:4183';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: path.join(TEMP_ROOT, 'pwa-check-' + Date.now()),
  args: ['--no-first-run', '--disable-gpu']
});
const page = await browser.newPage();
await page.goto(BASE + '/', { waitUntil: 'networkidle2' });
await sleep(2500);

const cdp = await page.target().createCDPSession();
const inst = await cdp.send('Page.getInstallabilityErrors').catch(() => ({ installabilityErrors: null }));
const mf = await cdp.send('Page.getAppManifest').catch(() => ({}));
const sw = await page.evaluate(async () => {
  const r = await navigator.serviceWorker.getRegistration();
  return { registered: !!r, controlled: !!navigator.serviceWorker.controller, scope: r?.scope || null };
});

const errors = inst.installabilityErrors || [];
console.log('manifest:', mf.url || '(未发现)');
console.log('可安装性错误:', errors.length ? JSON.stringify(errors) : '无');
console.log('service worker:', JSON.stringify(sw));
console.log(errors.length === 0 && mf.url && sw.registered ? '结论：满足安装条件' : '结论：不满足安装条件');
await browser.close();
