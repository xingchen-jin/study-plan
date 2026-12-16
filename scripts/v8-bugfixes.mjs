import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = process.env.STUDY_PLAN_TMP || path.resolve(PROJECT_ROOT, '..', 'Temp');
fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://localhost:5183';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const check = (name, ok, extra = '') => {
  results.push(!!ok);
  console.log((ok ? 'PASS · ' : 'FAIL · ') + name + (extra ? ' · ' + extra : ''));
};

const pad = (n) => (n < 10 ? '0' + n : '' + n);
const d0 = new Date();
const TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;
const NOW = Date.now();

const DEFAULT_SETTINGS = {
  theme: 'office',
  mode: 'system',
  focusMinutes: 25,
  breakMinutes: 5,
  sound: false,
  notify: false,
  showCreatedAt: true,
  bgOpacity: 42,
  bgBlur: 0,
  cardOpacity: 91,
  sidebarOpacity: 84,
  glassBlur: 8,
  borderStrength: 100,
  autoNextPomodoro: true,
  dataFolderPath: '%USERPROFILE%\\Documents\\StudyPlan'
};

const item = (id, title, extra = {}) => ({
  id,
  setId: 'n1',
  title,
  content: '内容 '.repeat(30),
  scope: 'daily',
  dueDate: null,
  mode: 'timer',
  targetMinutes: 60,
  pomoMinutes: 0,
  tasks: [],
  order: 0,
  createdAt: NOW,
  ...extra
});

const focusRec = (id, itemId, seconds) => ({
  id,
  ts: NOW - 600000,
  date: TODAY,
  periodKey: TODAY,
  setId: 'n1',
  itemId,
  kind: 'focus',
  seconds
});

const makeData = (items, records = [], timer = null) => ({
  version: 3,
  updatedAt: NOW,
  nodes: [
    {
      id: 'n1',
      parentId: null,
      name: '测试集合',
      color: '#4a6fa5',
      icon: '📘',
      createdAt: NOW,
      doneAt: null,
      childKind: 'item'
    }
  ],
  items,
  records,
  settings: DEFAULT_SETTINGS,
  timer
});

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: path.join(ROOT, '.v8-bugfixes-' + NOW),
  args: ['--no-first-run', '--disable-gpu', '--hide-scrollbars']
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200));
});

const writeData = (data) =>
  page.evaluate(
    (d) =>
      new Promise((res) => {
        const r = indexedDB.open('study-plan-db', 1);
        r.onupgradeneeded = () => {
          if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv');
        };
        r.onsuccess = () => {
          const tx = r.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(d, 'app-data');
          tx.oncomplete = () => {
            localStorage.setItem('app-data', JSON.stringify(d));
            res(true);
          };
          tx.onerror = () => res(false);
        };
      }),
    data
  );

const storeNow = () =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('study-plan-db', 1);
        r.onsuccess = () => {
          const q = r.result.transaction('kv', 'readonly').objectStore('kv').get('app-data');
          q.onsuccess = () => res(q.result || null);
          q.onerror = () => res(null);
        };
        r.onerror = () => res(null);
      })
  );

const reloadWith = async (data) => {
  await writeData(data);
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(800);
};

const clickModalFoot = (text) =>
  page.evaluate((t) => {
    const b = [...document.querySelectorAll('.modal-foot button')].find((x) =>
      x.textContent.replace(/\s+/g, '').includes(t.replace(/\s+/g, ''))
    );
    b?.click();
    return !!b;
  }, text);

const modalsInfo = () =>
  page.evaluate(() => ({
    count: document.querySelectorAll('.modal').length,
    titles: [...document.querySelectorAll('.modal-title')].map((x) => x.textContent || ''),
    overflow: document.body.style.overflow
  }));

const toastText = () => page.evaluate(() => document.querySelector('.toast')?.textContent || '');

const openFloatingTimer = async () => {
  await page.evaluate(() => document.querySelector('.float-timer')?.click());
  await sleep(400);
};

const endTimerFromModal = async () => {
  await openFloatingTimer();
  const ok = await clickModalFoot('结束计时');
  await sleep(450);
  return ok;
};

try {
  // ================= 一、弹层滚动锁泄漏（嵌套弹层卸载顺序）=================
  const fillers = [];
  for (let i = 0; i < 24; i++) fillers.push(item('f' + i, '滚动测试目标 ' + i, { order: i, targetMinutes: 25 }));
  const delItem = item('del1', '待删除目标', { order: 24, targetMinutes: 25 });
  await page.goto(`${BASE}/#/today`, { waitUntil: 'networkidle2' });
  await reloadWith(makeData([...fillers, delItem], []));

  const scrollProbe = async (start = 0) => {
    await page.evaluate((y) => window.scrollTo(0, y), start);
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.move(640, 360);
    await page.mouse.wheel({ deltaY: 320 });
    await sleep(250);
    const after = await page.evaluate(() => window.scrollY);
    return { before, after, moved: after > before, overflow: await page.evaluate(() => document.body.style.overflow) };
  };
  const sp0 = await scrollProbe(0);
  check('准备：页面较长时可正常滚动（无弹层）', sp0.moved && sp0.overflow === '', JSON.stringify(sp0));

  // 1.1 详情弹层 → 编辑弹层（两层同时存在）→ 关闭编辑弹层（两层同时卸载）
  await page.evaluate(() => document.querySelector('.item-row')?.click());
  await sleep(350);
  const s1 = await modalsInfo();
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.modal-foot button')].find((x) => x.textContent.trim() === '编辑');
    b?.click();
  });
  await sleep(350);
  const s2 = await modalsInfo();
  check(
    '详情弹层上再打开编辑弹层：两层弹层叠加且锁定页面滚动',
    s1.count === 1 && s1.overflow === 'hidden' && s2.count === 2 && s2.overflow === 'hidden',
    JSON.stringify({ s1, s2 })
  );
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.modal .modal-head button[aria-label="关闭"]')];
    btns[btns.length - 1]?.click();
  });
  await sleep(450);
  const s3 = await modalsInfo();
  const sp3 = await scrollProbe(0);
  check(
    '关闭编辑弹层（两个弹层同批卸载）后：body overflow 恢复且页面可再次滚动',
    s3.count === 0 && s3.overflow === '' && sp3.moved,
    JSON.stringify({ s3, sp3 })
  );

  // 1.2 详情弹层 → 删除确认 → 取消：内层关闭后外层仍在，滚动保持锁定；再关外层后恢复
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.item-row')].find((r) =>
      r.querySelector('.item-title')?.textContent?.includes('待删除目标')
    );
    row?.click();
  });
  await sleep(350);
  await page.evaluate(() => document.querySelector('.modal button[title="删除目标"]')?.click());
  await sleep(350);
  const s4 = await modalsInfo();
  await clickModalFoot('取消');
  await sleep(350);
  const s5 = await modalsInfo();
  check(
    '删除确认（取消）：内层关闭后仍保持外层滚动锁',
    s4.count === 2 && s4.overflow === 'hidden' && s5.count === 1 && s5.overflow === 'hidden',
    JSON.stringify({ s4, s5 })
  );
  await page.evaluate(() => document.querySelector('.modal .modal-head button[aria-label="关闭"]')?.click());
  await sleep(450);
  const s6 = await modalsInfo();
  const sp6 = await scrollProbe(0);
  check(
    '关闭详情弹层后：滚动锁完全释放',
    s6.count === 0 && s6.overflow === '' && sp6.moved,
    JSON.stringify({ s6, sp6 })
  );

  // 1.3 详情弹层 → 删除确认 → 确认删除（删除导致两层同时卸载）
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.item-row')].find((r) =>
      r.querySelector('.item-title')?.textContent?.includes('待删除目标')
    );
    row?.click();
  });
  await sleep(350);
  await page.evaluate(() => document.querySelector('.modal button[title="删除目标"]')?.click());
  await sleep(350);
  await clickModalFoot('确认删除');
  await sleep(500);
  const s7 = await modalsInfo();
  const sp7 = await scrollProbe(0);
  const afterDel = await storeNow();
  check(
    '删除确认（确认）：目标被删除、两层同时卸载后滚动锁释放且页面可滚动',
    s7.count === 0 &&
      s7.overflow === '' &&
      sp7.moved &&
      !afterDel.items.some((i) => i.id === 'del1'),
    JSON.stringify({ s7, sp7, items: afterDel.items.length })
  );

  // ================= 二、提前结束计时：记录与达标 =================
  // 2.1 51m 目标再专注 13m51s 后结束：计入并达标
  await reloadWith(
    makeData(
      [item('early', '提前结束目标')],
      [focusRec('r1', 'early', 3060)],
      {
        itemId: 'early',
        setId: 'n1',
        phase: 'focus',
        durationSec: 1500,
        accumulated: 0,
        startedAt: Date.now() - 831500,
        auto: true,
        chained: false
      }
    )
  );
  const earlyBefore = await page.evaluate(() => document.querySelector('.item-row')?.textContent?.replace(/\s+/g, ' ') || '');
  check('准备：提前结束前显示 51m / 1h 且未达标', earlyBefore.includes('51m / 1h') && !earlyBefore.includes('达标'), earlyBefore);
  await openFloatingTimer();
  await clickModalFoot('结束计时');
  await sleep(450);
  const toastEarly = await toastText();
  const earlyData = await storeNow();
  const earlyFocus = earlyData.records.filter((r) => r.itemId === 'early' && r.kind === 'focus');
  const earlyDone = earlyData.records.some((r) => r.itemId === 'early' && r.kind === 'done');
  const earlyRow = await page.evaluate(() => document.querySelector('.item-row')?.textContent?.replace(/\s+/g, ' ') || '');
  check(
    '提前结束计时（51m + 约 13m51s）计入实际秒数并派生达标',
    earlyData.timer === null &&
      earlyFocus.length === 2 &&
      earlyFocus[1].seconds >= 830 &&
      earlyFocus[1].seconds <= 834 &&
      earlyDone &&
      earlyRow.includes('1h5m / 1h') &&
      earlyRow.includes('达标'),
    JSON.stringify({ seconds: earlyFocus[1]?.seconds, done: earlyDone, row: earlyRow.slice(0, 70) })
  );
  check(
    '结束计时 toast 明确说明计入的目标、时长与达标结果（UI 显示优化）',
    toastEarly.includes('已结束计时') &&
      toastEarly.includes('已计入「提前结束目标」') &&
      toastEarly.includes('目标已达标') &&
      toastEarly.includes('13 分'),
    toastEarly
  );

  // 2.2 不足 60 秒但刚好补满目标：仍应记录并达标
  await reloadWith(
    makeData(
      [item('shortOk', '补满目标', { targetMinutes: 1 })],
      [focusRec('r2', 'shortOk', 45)],
      {
        itemId: 'shortOk',
        setId: 'n1',
        phase: 'focus',
        durationSec: 900,
        accumulated: 0,
        startedAt: Date.now() - 20000,
        auto: true,
        chained: false
      }
    )
  );
  await openFloatingTimer();
  await clickModalFoot('结束计时');
  await sleep(450);
  const toastShortOk = await toastText();
  const okData = await storeNow();
  const okFocus = okData.records.filter((r) => r.itemId === 'shortOk' && r.kind === 'focus');
  const okDone = okData.records.some((r) => r.itemId === 'shortOk' && r.kind === 'done');
  check(
    '提前结束不足 60 秒但正好让目标达标：记录实际秒数并完成目标',
    okData.timer === null &&
      okFocus.length === 2 &&
      okFocus[1].seconds >= 18 &&
      okFocus[1].seconds <= 22 &&
      okDone &&
      toastShortOk.includes('目标已达标'),
    JSON.stringify({ records: okFocus.map((r) => r.seconds), done: okDone, toast: toastShortOk })
  );

  // 2.3 不足 60 秒且未达标：不记录，toast 说明原因
  await reloadWith(
    makeData(
      [item('shortNo', '短时未达标')],
      [],
      {
        itemId: 'shortNo',
        setId: 'n1',
        phase: 'focus',
        durationSec: 1500,
        accumulated: 0,
        startedAt: Date.now() - 20000,
        auto: true,
        chained: false
      }
    )
  );
  await openFloatingTimer();
  await clickModalFoot('结束计时');
  await sleep(450);
  const toastShortNo = await toastText();
  const noData = await storeNow();
  check(
    '提前结束不足 60 秒且未达标：不写入记录，并提示未计入时长',
    noData.timer === null &&
      noData.records.filter((r) => r.itemId === 'shortNo').length === 0 &&
      toastShortNo.includes('已结束计时') &&
      toastShortNo.includes('不足 1 分钟') &&
      toastShortNo.includes('未计入时长'),
    JSON.stringify({ records: noData.records.length, toast: toastShortNo })
  );

  // ================= 三、切换目标时结算上一段未结算的专注 =================
  await reloadWith(
    makeData(
      [
        item('swFrom', '切换前目标', { order: 0 }),
        item('swTo', '切换后目标', { order: 1 })
      ],
      [],
      {
        itemId: 'swFrom',
        setId: 'n1',
        phase: 'focus',
        durationSec: 1500,
        accumulated: 769.709,
        startedAt: null,
        auto: true,
        chained: false
      }
    )
  );
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.item-row')].find((r) =>
      r.querySelector('.item-title')?.textContent?.includes('切换后目标')
    );
    const b = [...(row?.querySelectorAll('button') || [])].find((x) => x.textContent.includes('开始'));
    b?.click();
  });
  await sleep(500);
  const swToast = await toastText();
  const swData = await storeNow();
  const swRec = swData.records.find((r) => r.itemId === 'swFrom' && r.kind === 'focus');
  check(
    '开始另一个目标时：上一段暂停中的专注（769 秒）自动结算进原目标，不再静默丢弃',
    swRec && swRec.seconds === 769 && swData.timer?.itemId === 'swTo',
    JSON.stringify({ rec: swRec?.seconds, timerItem: swData.timer?.itemId })
  );
  check(
    '切换结算时 toast 说明已把上一段专注计入哪个目标',
    swToast.includes('已切换计时') && swToast.includes('已计入「切换前目标」') && swToast.includes('12 分'),
    swToast
  );

  check('全流程无页面运行时错误', errs.length === 0, errs.slice(0, 3).join(' | '));
} finally {
  const passed = results.filter(Boolean).length;
  console.log(`\n结果：${passed}/${results.length} 项通过`);
  await browser.close();
  process.exit(passed === results.length ? 0 : 1);
}
