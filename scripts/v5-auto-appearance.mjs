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
const TODAY = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
})();

async function waitFor(fn, timeout = 8000, step = 100) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try {
      last = await fn();
      if (last) return last;
    } catch {
      last = undefined;
    }
    await sleep(step);
  }
  return last;
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: path.join(ROOT, '.v5-adaptive-' + Date.now()),
  args: ['--no-first-run', '--disable-gpu', '--hide-scrollbars']
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 940 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200));
});

const storeNow = () =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('study-plan-db', 1);
        r.onsuccess = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('kv')) return res(null);
          const tx = db.transaction('kv', 'readonly');
          const q = tx.objectStore('kv').get('app-data');
          q.onsuccess = () => res(q.result || null);
          q.onerror = () => res(null);
        };
        r.onerror = () => res(null);
      })
  );

const writeData = (data) =>
  page.evaluate(
    (d) =>
      new Promise((res) => {
        const r = indexedDB.open('study-plan-db', 1);
        r.onupgradeneeded = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        };
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(d, 'app-data');
          tx.oncomplete = () => {
            localStorage.setItem('app-data', JSON.stringify(d));
            res(true);
          };
          tx.onerror = () => res(false);
        };
        r.onerror = () => res(false);
      }),
    data
  );

const reload = async (hash = 'today') => {
  await page.goto(`${BASE}/#/${hash}`, { waitUntil: 'networkidle2' });
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(900);
};

const setRange = (sel, value) =>
  page.evaluate(
    (s, v) => {
      const el = document.querySelector(s);
      if (!el) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    },
    sel,
    value
  );

const clickRowStart = (title) =>
  page.evaluate((t) => {
    const row = [...document.querySelectorAll('.item-row')].find((e) =>
      e.querySelector('.item-title')?.textContent?.includes(t)
    );
    const b = [...(row?.querySelectorAll('button') || [])].find((x) => x.textContent.includes('开始'));
    b?.click();
    return !!b;
  }, title);

const clickModalFoot = (label) =>
  page.evaluate((l) => {
    const b = [...document.querySelectorAll('.modal-foot button')].find((x) => x.textContent.includes(l));
    b?.click();
    return !!b;
  }, label);

/** 读取任意颜色的 alpha（兼容 rgba / color(srgb ... / a)） */
const alphaOf = (color) => {
  if (!color || color === 'transparent') return 0;
  const slash = color.match(/\/\s*([0-9.]+)\s*\)/);
  if (slash) return parseFloat(slash[1]);
  const rgba = color.match(/rgba?\([^)]*?,\s*([0-9.]+)\s*\)/);
  if (rgba) return parseFloat(rgba[1]);
  return 1;
};

// ================= 准备测试数据 =================
const NOW = Date.now();
const mkItem = (id, title, extra = {}) => ({
  id,
  setId: 'S',
  title,
  content: '',
  scope: 'daily',
  dueDate: null,
  mode: 'timer',
  targetMinutes: 1,
  pomoMinutes: 0.03,
  tasks: [],
  order: 0,
  createdAt: NOW,
  ...extra
});
const mkFocus = (id, itemId, seconds) => ({
  id,
  ts: NOW - 60000,
  date: TODAY,
  periodKey: TODAY,
  setId: 'S',
  itemId,
  kind: 'focus',
  seconds
});

const seed = {
  version: 3,
  nodes: [
    { id: 'S', parentId: null, name: '测试计划集', color: '#4a6fa5', icon: '📘', createdAt: NOW, childKind: 'item', doneAt: null },
    ...Array.from({ length: 6 }, (_, i) => ({
      id: 'C' + i,
      parentId: null,
      name: '集合' + (i + 1),
      color: '#5b8c85',
      icon: '📗',
      createdAt: NOW,
      childKind: null,
      doneAt: null
    }))
  ],
  items: [
    mkItem('live', '连续番茄目标', { order: 0, targetMinutes: 1, pomoMinutes: 0.03 }),
    mkItem('zero', '无休息衔接目标', { order: 1, targetMinutes: 1, pomoMinutes: 0.03 }),
    mkItem('off', '单段停止目标', { order: 2, targetMinutes: 1, pomoMinutes: 0.03 }),
    mkItem('restore', '刷新衔接目标', { order: 3, targetMinutes: 2, pomoMinutes: 1 }),
    mkItem('skip', '跳过休息目标', { order: 4, targetMinutes: 1, pomoMinutes: 0.04 })
  ],
  // 只预置旧版设置字段，验证新字段迁移后取“原来的默认值”
  records: [mkFocus('f-live', 'live', 57), mkFocus('f-zero', 'zero', 57), mkFocus('f-skip', 'skip', 57)],
  settings: {
    theme: 'office',
    mode: 'light',
    focusMinutes: 1,
    breakMinutes: 0.05,
    sound: false,
    notify: false,
    showCreatedAt: true
  },
  timer: null
};
await page.goto(BASE + '/#/settings', { waitUntil: 'networkidle2' });
await sleep(500);
await writeData(seed);
await reload('settings');

// ================= 一、卡片外观设置 =================
const init = await page.evaluate(() => {
  const root = getComputedStyle(document.documentElement);
  const card = document.querySelector('.stat-card');
  const sidebar = document.querySelector('.sidebar');
  const row = [...document.querySelectorAll('.set-row')].find((e) => e.textContent.includes('连续番茄'));
  return {
    cardOpacity: document.querySelector('#card-opacity')?.value,
    sidebarOpacity: document.querySelector('#sidebar-opacity')?.value,
    glassBlur: document.querySelector('#glass-blur')?.value,
    borderStrength: document.querySelector('#border-strength')?.value,
    varCard: document.documentElement.style.getPropertyValue('--card-alpha'),
    varSide: document.documentElement.style.getPropertyValue('--sidebar-alpha'),
    varBlur: document.documentElement.style.getPropertyValue('--glass-blur'),
    varBorder: document.documentElement.style.getPropertyValue('--border-strength'),
    varFilter: document.documentElement.style.getPropertyValue('--glass-filter'),
    cardBg: card ? getComputedStyle(card).backgroundColor : '',
    cardBorder: card ? getComputedStyle(card).borderTopColor : '',
    cardFilter: card ? getComputedStyle(card).backdropFilter : '',
    sideBg: sidebar ? getComputedStyle(sidebar).backgroundColor : '',
    sideFilter: sidebar ? getComputedStyle(sidebar).backdropFilter : '',
    autoToggle: row ? row.querySelector('button[aria-pressed]')?.getAttribute('aria-pressed') : null,
    defaultPresetOn: document.querySelector('[data-preset="default"]')?.classList.contains('on'),
    rootFont: parseFloat(root.fontSize)
  };
});
check(
  '外观新滑块默认值与原来一致（卡片91 / 侧栏84 / 模糊8 / 边框100）',
  init.cardOpacity === '91' && init.sidebarOpacity === '84' && init.glassBlur === '8' && init.borderStrength === '100',
  `${init.cardOpacity}/${init.sidebarOpacity}/${init.glassBlur}/${init.borderStrength}`
);
check(
  '默认预设高亮且 CSS 变量正确写入',
  init.defaultPresetOn && init.varCard === '91%' && init.varSide === '84%' && init.varBlur === '8px' && init.varBorder === '100%' && init.varFilter.includes('blur(8px)'),
  `${init.varCard} ${init.varSide} ${init.varBlur} ${init.varFilter}`
);
check(
  '卡片与侧边栏实际应用了不透明度与毛玻璃',
  Math.abs(alphaOf(init.cardBg) - 0.91) < 0.03 && Math.abs(alphaOf(init.sideBg) - 0.84) < 0.03 && init.cardFilter.includes('blur(8px)') && init.sideFilter.includes('blur(8px)'),
  `cardAlpha=${alphaOf(init.cardBg).toFixed(2)} sideAlpha=${alphaOf(init.sideBg).toFixed(2)} filter=${init.cardFilter}`
);
check('连续番茄默认开启', init.autoToggle === 'true', String(init.autoToggle));

// 手动拖动四个滑块
await setRange('#card-opacity', 60);
await setRange('#sidebar-opacity', 50);
await setRange('#glass-blur', 0);
await setRange('#border-strength', 0);
await sleep(350);
const custom = await page.evaluate(() => {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const card = document.querySelector('.stat-card');
  const sidebar = document.querySelector('.sidebar');
  return {
    varCard: root.style.getPropertyValue('--card-alpha'),
    varSide: root.style.getPropertyValue('--sidebar-alpha'),
    varBlur: root.style.getPropertyValue('--glass-blur'),
    varFilter: root.style.getPropertyValue('--glass-filter'),
    varBorder: root.style.getPropertyValue('--border-strength'),
    cardBg: getComputedStyle(card).backgroundColor,
    cardBorder: getComputedStyle(card).borderTopColor,
    cardFilter: getComputedStyle(card).backdropFilter,
    sideBg: getComputedStyle(sidebar).backgroundColor,
    presetOn: [...document.querySelectorAll('.preset-btn.on')].length,
    computedSideVar: cs.getPropertyValue('--sidebar-alpha').trim()
  };
});
check(
  '拖动滑块即时更新 CSS 变量与数值标签',
  custom.varCard === '60%' && custom.varSide === '50%' && custom.varBlur === '0px' && custom.varBorder === '0%' && custom.varFilter === 'none',
  `${custom.varCard} ${custom.varSide} ${custom.varBorder} ${custom.varFilter}`
);
check(
  '调整后卡片/侧边栏底色 alpha 与模糊实时变化',
  Math.abs(alphaOf(custom.cardBg) - 0.6) < 0.03 && Math.abs(alphaOf(custom.sideBg) - 0.5) < 0.03 && custom.cardFilter === 'none',
  `card=${alphaOf(custom.cardBg).toFixed(2)} side=${alphaOf(custom.sideBg).toFixed(2)} filter=${custom.cardFilter}`
);
check(
  '边框强度 0% 时卡片描边透明，且自定义值不再命中预设',
  alphaOf(custom.cardBorder) === 0 && custom.presetOn === 0,
  `${custom.cardBorder} presets=${custom.presetOn}`
);

// 预设：磨砂 + 刷新持久化
await page.evaluate(() => document.querySelector('[data-preset="frosted"]')?.click());
await sleep(350);
const frosted = await page.evaluate(() => ({
  card: document.querySelector('#card-opacity')?.value,
  side: document.querySelector('#sidebar-opacity')?.value,
  blur: document.querySelector('#glass-blur')?.value,
  border: document.querySelector('#border-strength')?.value,
  on: document.querySelector('[data-preset="frosted"]')?.classList.contains('on'),
  filter: document.documentElement.style.getPropertyValue('--glass-filter')
}));
check(
  '「磨砂」预设套用 80/72/18px/85% 并高亮',
  frosted.card === '80' && frosted.side === '72' && frosted.blur === '18' && frosted.border === '85' && frosted.on && frosted.filter.includes('blur(18px)'),
  JSON.stringify(frosted)
);
await reload('settings');
const persisted = await page.evaluate(() => ({
  card: document.querySelector('#card-opacity')?.value,
  side: document.querySelector('#sidebar-opacity')?.value,
  blur: document.querySelector('#glass-blur')?.value,
  border: document.querySelector('#border-strength')?.value,
  on: document.querySelector('[data-preset="frosted"]')?.classList.contains('on'),
  dbProbe: document.documentElement.style.getPropertyValue('--card-alpha')
}));
check(
  '刷新后外观设置保留',
  persisted.card === '80' && persisted.side === '72' && persisted.blur === '18' && persisted.border === '85' && persisted.on && persisted.dbProbe === '80%',
  JSON.stringify(persisted)
);
await page.screenshot({ path: path.join(ROOT, '.shots', 'v5-settings-1920.png') });

// 纯色 / 回到默认
await page.evaluate(() => document.querySelector('[data-preset="solid"]')?.click());
await sleep(350);
const solid = await page.evaluate(() => {
  const card = document.querySelector('.stat-card');
  const side = document.querySelector('.sidebar');
  return {
    card: document.querySelector('#card-opacity')?.value,
    filter: document.documentElement.style.getPropertyValue('--glass-filter'),
    cardBg: getComputedStyle(card).backgroundColor,
    sideBg: getComputedStyle(side).backgroundColor,
    cardFilter: getComputedStyle(card).backdropFilter
  };
});
check(
  '「纯色」预设完全不透明且关闭毛玻璃',
  solid.card === '100' && solid.filter === 'none' && alphaOf(solid.cardBg) === 1 && alphaOf(solid.sideBg) === 1 && solid.cardFilter === 'none',
  `cardAlpha=${alphaOf(solid.cardBg)} sideAlpha=${alphaOf(solid.sideBg)} filter=${solid.cardFilter}`
);
await page.evaluate(() => document.querySelector('[data-preset="default"]')?.click());
await sleep(350);
const back = await page.evaluate(() => ({
  card: document.querySelector('#card-opacity')?.value,
  side: document.querySelector('#sidebar-opacity')?.value,
  blur: document.querySelector('#glass-blur')?.value,
  border: document.querySelector('#border-strength')?.value,
  on: document.querySelector('[data-preset="default"]')?.classList.contains('on')
}));
check('「默认」预设恢复到原有观感', back.card === '91' && back.side === '84' && back.blur === '8' && back.border === '100' && back.on, JSON.stringify(back));

// ================= 二、窗口自适应缩放 =================
const measure = async (w, h, hash = 'today') => {
  await page.setViewport({ width: w, height: h });
  await page.goto(`${BASE}/#/${hash}`, { waitUntil: 'networkidle2' });
  await sleep(650);
  return page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const main = document.querySelector('.main');
    const inner = document.querySelector('.main-inner');
    const heroTitle = document.querySelector('.hero-title');
    const rowTitle = document.querySelector('.item-title');
    const sidebar = document.querySelector('.sidebar');
    const tabbar = document.querySelector('.tabbar');
    return {
      root: parseFloat(cs.fontSize),
      heroTitle: heroTitle ? parseFloat(getComputedStyle(heroTitle).fontSize) : 0,
      rowTitle: rowTitle ? parseFloat(getComputedStyle(rowTitle).fontSize) : 0,
      innerW: inner ? inner.getBoundingClientRect().width : 0,
      mainW: main ? main.getBoundingClientRect().width : 0,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      sidebarDisplay: sidebar ? getComputedStyle(sidebar).display : '',
      tabbarDisplay: tabbar ? getComputedStyle(tabbar).display : ''
    };
  });
};

const m1280 = await measure(1280, 900);
const m1600 = await measure(1600, 1000);
const m1920 = await measure(1920, 1080);
const m2560 = await measure(2560, 1440);
check(
  '根字号随窗口线性放大（1280=16 / 1600≈17.5 / 1920≈19 / 2560=20）',
  m1280.root > 15.9 && m1280.root < 16.2 && m1600.root > 17 && m1600.root < 18 && m1920.root > 18.7 && m1920.root < 19.4 && m2560.root === 20,
  `${m1280.root} / ${m1600.root} / ${m1920.root} / ${m2560.root}`
);
check(
  '标题、列表文字随根字号同步缩放（1920 约为 1280 的 1.19 倍）',
  Math.abs(m1920.heroTitle / m1280.heroTitle - m1920.root / m1280.root) < 0.02 &&
    Math.abs(m1920.rowTitle / m1280.rowTitle - m1920.root / m1280.root) < 0.02,
  `title ${m1280.heroTitle}→${m1920.heroTitle}, row ${m1280.rowTitle}→${m1920.rowTitle}`
);
check(
  '宽屏内容区明显伸展，不再局限于 1020px 留大片空白',
  m1920.innerW > 1350 && m1920.innerW / m1920.mainW > 0.82 && m2560.innerW >= m1920.innerW && m1280.innerW <= m1280.mainW,
  `inner 1280=${m1280.innerW.toFixed(0)} 1920=${m1920.innerW.toFixed(0)} (${(m1920.innerW / m1920.mainW * 100).toFixed(0)}%) 2560=${m2560.innerW.toFixed(0)}`
);
check(
  '各宽度下均无横向溢出',
  !m1280.overflow && !m1600.overflow && !m1920.overflow && !m2560.overflow,
  `overflow ${m1280.overflow}/${m1600.overflow}/${m1920.overflow}/${m2560.overflow}`
);
await page.screenshot({ path: path.join(ROOT, '.shots', 'v5-today-1920.png'), fullPage: false });

// 计划集卡片网格列数、设置页双列、移动端
await page.setViewport({ width: 1920, height: 1080 });
await page.goto(BASE + '/#/plans', { waitUntil: 'networkidle2' });
await sleep(600);
const plansWide = await page.evaluate(() => {
  const grid = document.querySelector('.card-grid');
  const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0;
  return { cols, tiles: document.querySelectorAll('.tile').length, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
});
check('计划集卡片网格在宽屏自动增列（≥4 列）', plansWide.cols >= 4 && plansWide.tiles >= 6 && !plansWide.overflow, JSON.stringify(plansWide));
await page.goto(BASE + '/#/settings', { waitUntil: 'networkidle2' });
await page.setViewport({ width: 1920, height: 1080 });
await sleep(500);
const settingsWide = await page.evaluate(() => {
  const grid = document.querySelector('.settings-grid');
  const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0;
  return { cols, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
});
check('设置页在宽屏自动双列排布', settingsWide.cols === 2 && !settingsWide.overflow, JSON.stringify(settingsWide));

const m390 = await measure(390, 844, 'today');
check(
  '移动端（390px）保持原有单列布局与底部导航，无横向溢出',
  m390.root === 16 && m390.sidebarDisplay === 'none' && m390.tabbarDisplay === 'flex' && !m390.overflow && m390.innerW <= 390,
  JSON.stringify(m390)
);

// 回到桌面
await page.setViewport({ width: 1360, height: 940 });
await page.goto(BASE + '/#/today', { waitUntil: 'networkidle2' });
await sleep(700);

// ================= 三、连续番茄：真实到点自动循环 =================
await clickRowStart('连续番茄目标');
await sleep(400);
let d = await storeNow();
check(
  '开始番茄后进入连续模式（auto=true，首段 2 秒）',
  d.timer && d.timer.phase === 'focus' && d.timer.auto === true && d.timer.durationSec === 2,
  JSON.stringify(d.timer)
);
const domFocus = await page.evaluate(() => ({
  modal: !!document.querySelector('.modal'),
  cont: document.querySelector('.timer-cont')?.textContent || '',
  foot: [...document.querySelectorAll('.modal-foot button')].map((b) => b.textContent.trim())
}));
check('连续番茄运行时弹层展示连续提示', domFocus.modal && domFocus.cont.includes('连续番茄') && domFocus.cont.includes('达标前自动衔接'), domFocus.cont);

// 等第一段专注结束 → 自动进入休息
const toBreak = await waitFor(async () => {
  const s = await storeNow();
  return s?.timer && s.timer.phase === 'break' && s.timer.auto === true ? s : null;
}, 6000, 80);
check('第一段专注结束且目标未达标 → 自动开始休息', !!toBreak, toBreak ? JSON.stringify(toBreak.timer) : 'timeout');
const breakDom = await page.evaluate(() => ({
  title: document.querySelector('.modal-title')?.textContent?.trim() || '',
  cont: document.querySelector('.timer-cont')?.textContent || '',
  skipBtn: [...document.querySelectorAll('.modal-foot button')].map((b) => b.textContent.trim()).find((t) => t.includes('跳过休息')) || ''
}));
check(
  '休息阶段弹层标题与跳过按钮提示连续',
  breakDom.title === '休息中' && breakDom.cont.includes('连续番茄') && breakDom.skipBtn.includes('跳过休息并继续'),
  JSON.stringify(breakDom)
);
await page.screenshot({ path: path.join(ROOT, '.shots', 'v5-continuous-break.png') });

// 休息结束 → 自动开始下一段（只剩 1 秒，自动缩短到刚好补足）
const nextFocus = await waitFor(async () => {
  const s = await storeNow();
  return s?.timer && s.timer.phase === 'focus' && s.timer.auto === true && s.timer.durationSec === 1 ? s : null;
}, 7000, 80);
check(
  '休息结束后自动开始下一段专注，并把最后一段缩短到剩余 1 秒',
  !!nextFocus,
  nextFocus ? JSON.stringify(nextFocus.timer) : 'timeout'
);
// 最后一段到点达标：新版不再自动返回，照常进入休息并继续循环
const afterDone = await waitFor(async () => {
  const s = await storeNow();
  return s &&
    s.timer &&
    s.timer.phase === 'break' &&
    s.timer.auto === true &&
    s.records.some((r) => r.itemId === 'live' && r.kind === 'done' && r.periodKey === TODAY)
    ? s
    : null;
}, 6000, 80);
check('最后一段到点达标后不自动返回，照常进入休息（timer 保持 break/auto）', !!afterDone, afterDone ? JSON.stringify(afterDone.timer) : 'timeout');
const liveRecs = afterDone ? afterDone.records.filter((r) => r.itemId === 'live' && r.kind === 'focus') : [];
check(
  '连续两段专注都写入记录（2 秒 + 1 秒 加上原 57 秒 = 60 秒）',
  liveRecs.reduce((n, r) => n + (r.seconds || 0), 0) === 60,
  JSON.stringify(liveRecs.map((r) => r.seconds))
);
const doneRecs = afterDone ? afterDone.records.filter((r) => r.itemId === 'live' && r.kind === 'done') : [];
check('达标只生成一条 done 记录', doneRecs.length === 1, `done=${doneRecs.length}`);

// 休息结束后仍自动开始下一段专注（完整番茄时长 2 秒），持续循环
const loopFocus = await waitFor(async () => {
  const s = await storeNow();
  return s &&
    s.timer &&
    s.timer.phase === 'focus' &&
    s.timer.auto === true &&
    s.timer.durationSec === 2 &&
    typeof s.timer.startedAt === 'number' &&
    s.records.some((r) => r.itemId === 'live' && r.kind === 'done')
    ? s
    : null;
}, 8000, 80);
check('达标后休息结束仍自动开始下一段专注（完整时长），不自动停止', !!loopFocus, loopFocus ? JSON.stringify(loopFocus.timer) : 'timeout');
await sleep(350);
const endedDom = await page.evaluate(() => ({
  modal: !!document.querySelector('.modal'),
  title: document.querySelector('.modal-title')?.textContent?.trim() || '',
  rowDone: [...document.querySelectorAll('.item-row')].some(
    (e) => e.querySelector('.item-title')?.textContent?.includes('连续番茄目标') && e.classList.contains('is-done')
  ),
  cont: document.querySelector('.timer-cont')?.textContent || '',
  contDone: !!document.querySelector('.timer-cont.is-done'),
  foot: [...document.querySelectorAll('.modal-foot button')].map((b) => b.textContent.trim())
}));
check(
  '达标后弹层仍停留在专注中、目标行显示已完成、提示只写「目标已达标」',
  endedDom.modal && endedDom.title === '专注中' && endedDom.rowDone && endedDom.contDone &&
    endedDom.cont.includes('目标已达标') && !endedDom.cont.includes('自动返回') && !endedDom.cont.includes('结束后返回'),
  JSON.stringify(endedDom)
);
check('弹层停止按钮已改为「结束计时」', endedDom.foot.includes('结束计时') && !endedDom.foot.includes('放弃本段'), JSON.stringify(endedDom.foot));

// ================= 四、休息时长 0：无缝衔接下一段 =================
d = await storeNow();
d.settings.breakMinutes = 0;
d.timer = null;
await writeData(d);
await reload('today');
await clickRowStart('无休息衔接目标');
const sawBreak = { hit: false };
let zeroDone = false;
let zeroTimer = null;
const zeroStart = Date.now();
while (Date.now() - zeroStart < 8000) {
  const s = await storeNow();
  if (s?.timer?.phase === 'break') sawBreak.hit = true;
  if (s && s.timer && s.records.some((r) => r.itemId === 'zero' && r.kind === 'done' && r.periodKey === TODAY)) {
    zeroDone = true;
    zeroTimer = s.timer;
    break;
  }
  await sleep(70);
}
check(
  '休息时长为 0 时无缝衔接下一段，达标后仍继续计时（不返回、不进入休息）',
  zeroDone && !sawBreak.hit && !!zeroTimer && zeroTimer.phase === 'focus' && zeroTimer.auto === true && typeof zeroTimer.startedAt === 'number',
  `done=${zeroDone} sawBreak=${sawBreak.hit} timer=${JSON.stringify(zeroTimer)}`
);

// ================= 五、刷新恢复时自动衔接两轮 =================
d = await storeNow();
d.settings.breakMinutes = 0.05;
d.settings.autoNextPomodoro = true;
d.timer = {
  itemId: 'restore',
  setId: 'S',
  phase: 'focus',
  durationSec: 60,
  accumulated: 0,
  startedAt: Date.now() - 65000,
  auto: true
};
await writeData(d);
await reload('today');
d = await storeNow();
check(
  '刷新时已到点的专注自动结算，未达标则自动进入休息',
  d.timer && d.timer.phase === 'break' && d.timer.auto === true && d.records.some((r) => r.itemId === 'restore' && r.kind === 'focus' && r.seconds === 60),
  JSON.stringify(d.timer)
);
// 让休息也过期
d.timer.startedAt = Date.now() - 5000;
await writeData(d);
await reload('today');
d = await storeNow();
check(
  '休息过期后自动开始下一段专注（剩余 60 秒）',
  d.timer && d.timer.phase === 'focus' && d.timer.auto === true && d.timer.durationSec === 60 && d.timer.startedAt,
  JSON.stringify(d.timer)
);
// 第二段也过期 → 达标结束
d.timer.startedAt = Date.now() - 65000;
await writeData(d);
await reload('today');
d = await storeNow();
check(
  '两段累计 120 秒达标后不返回，照常进入休息并保持连续（timer 为 break/auto）',
  !!d.timer && d.timer.phase === 'break' && d.timer.auto === true && d.timer.chained === true &&
    d.records.some((r) => r.itemId === 'restore' && r.kind === 'done' && r.periodKey === TODAY),
  JSON.stringify({ timer: d.timer, focus: d.records.filter((r) => r.itemId === 'restore' && r.kind === 'focus').map((r) => r.seconds) })
);

// ================= 六、关闭连续番茄：单段结束即停 =================
d = await storeNow();
d.settings.autoNextPomodoro = false;
d.settings.breakMinutes = 0.05;
d.timer = null;
await writeData(d);
await reload('today');
await clickRowStart('单段停止目标');
await sleep(350);
d = await storeNow();
check('关闭连续番茄后开始计时 auto=false', d.timer && d.timer.auto === false && d.timer.phase === 'focus', JSON.stringify(d.timer));
const stopped = await waitFor(async () => {
  const s = await storeNow();
  return s && !s.timer ? s : null;
}, 6000, 100);
check(
  '关闭连续番茄后第一段结束即停（未达标也不进入休息/下一段）',
  !!stopped && !stopped.records.some((r) => r.itemId === 'off' && r.kind === 'done'),
  stopped ? `focus=${stopped.records.filter((r) => r.itemId === 'off' && r.kind === 'focus').length}` : 'timeout'
);

// ================= 七、跳过休息 → 立即开始下一段 =================
d = await storeNow();
d.settings.autoNextPomodoro = true;
d.settings.breakMinutes = 1.5; // 90 秒休息，方便从容点击跳过
d.timer = null;
await writeData(d);
await reload('today');
await clickRowStart('跳过休息目标');
const toBreak2 = await waitFor(async () => {
  const s = await storeNow();
  return s?.timer && s.timer.phase === 'break' && s.timer.auto === true ? s : null;
}, 6000, 80);
check('跳过休息用例先进入休息阶段', !!toBreak2, toBreak2 ? JSON.stringify(toBreak2.timer) : 'timeout');
const skipped = await clickModalFoot('跳过休息');
await sleep(500);
d = await storeNow();
check(
  '点击「跳过休息并继续」后立即开始下一段专注而非结束',
  skipped && d.timer && d.timer.phase === 'focus' && d.timer.auto === true && typeof d.timer.startedAt === 'number' && d.timer.durationSec === 1,
  JSON.stringify(d.timer)
);
const skipDom = await page.evaluate(() => ({
  title: document.querySelector('.modal-title')?.textContent?.trim() || '',
  cont: document.querySelector('.timer-cont')?.textContent || ''
}));
check('跳过休息后仍停留在连续番茄弹层中', skipDom.title === '专注中' && skipDom.cont.includes('连续番茄'), JSON.stringify(skipDom));
// 「结束计时」收尾
await clickModalFoot('结束计时');
await sleep(500);
d = await storeNow();
check('「结束计时」可随时结束连续番茄', d.timer === null, JSON.stringify(d.timer));

// ================= 八、设置页开关联动 =================
await page.goto(BASE + '/#/settings', { waitUntil: 'networkidle2' });
await sleep(600);
const toggleRes = await page.evaluate(() => {
  const row = [...document.querySelectorAll('.set-row')].find((e) => e.textContent.includes('连续番茄'));
  const btn = row?.querySelector('button[aria-pressed]');
  btn?.click();
  return !!btn;
});
await sleep(400);
const autoOff = await storeNow();
check('设置页可关闭连续番茄并持久化', toggleRes && autoOff.settings.autoNextPomodoro === false, String(autoOff.settings.autoNextPomodoro));

check('全流程无页面运行时错误', errs.length === 0, errs.slice(0, 3).join(' | '));

const passed = results.filter(Boolean).length;
console.log(`\n结果：${passed}/${results.length} 项通过`);
await browser.close();
process.exit(passed === results.length ? 0 : 1);
