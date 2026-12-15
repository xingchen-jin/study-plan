import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = process.env.STUDY_PLAN_TMP || path.resolve(PROJECT_ROOT, '..', 'Temp');
fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://localhost:5183';
const DIRNAME = 'v6-data-folder';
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

// 预期旋律（与 src/lib/notify.ts 一致）
const START = [880, 1318];
const END = [880, 1108, 1318];
const GOAL = [1047, 1319, 1568, 2093, 1047, 1319, 1568, 2093];
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: path.join(ROOT, '.v6-checklist1-' + Date.now()),
  args: ['--no-first-run', '--disable-gpu', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required']
});
try {
  await browser.defaultBrowserContext().overridePermissions(BASE, ['clipboard-read', 'clipboard-write']);
} catch {
  /* 剪贴板权限不可覆盖时，下方用 toast 兜底 */
}

const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 940 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200));
});

// 在页面脚本运行前安装监听：记录 AudioContext 振荡器频率 / 波形、Notification 调用
await page.evaluateOnNewDocument(() => {
  window.__cueLog = [];
  window.__notifyLog = [];
  window.__clipLog = [];
  window.__clipMode = 'ok';
  const clip = {
    _last: '',
    writeText: async (t) => {
      if (window.__clipMode === 'fail') throw new Error('clipboard denied (test)');
      clip._last = String(t);
      window.__clipLog.push(String(t));
    },
    readText: async () => clip._last
  };
  try {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => clip });
  } catch {
    /* ignore */
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC && AC.prototype && AC.prototype.createOscillator) {
    const origCreate = AC.prototype.createOscillator;
    AC.prototype.createOscillator = function () {
      const osc = origCreate.apply(this, arguments);
      const origStart = osc.start.bind(osc);
      osc.start = function (when) {
        window.__cueLog.push({
          freq: Math.round(osc.frequency.value),
          type: String(osc.type),
          when: Number(when) || 0,
          at: performance.now()
        });
        return origStart(when);
      };
      return osc;
    };
  }
  const FakeNotify = function (title, opts) {
    window.__notifyLog.push({
      title: String(title),
      body: (opts && opts.body) || '',
      tag: (opts && opts.tag) || ''
    });
    return { close() {} };
  };
  FakeNotify.permission = 'granted';
  FakeNotify.requestPermission = () => Promise.resolve('granted');
  try {
    Object.defineProperty(window, 'Notification', { configurable: true, writable: true, value: FakeNotify });
  } catch {
    /* ignore */
  }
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

const cueLog = () => page.evaluate(() => (window.__cueLog || []).map((e) => ({ ...e })));
const notifyLog = () => page.evaluate(() => (window.__notifyLog || []).map((e) => ({ ...e })));
const resetCues = () =>
  page.evaluate(() => {
    window.__cueLog = [];
    window.__notifyLog = [];
  });
const freqs = (arr) => arr.map((e) => e.freq);

const clickRowStart = (title) =>
  page.evaluate((t) => {
    const row = [...document.querySelectorAll('.item-row')].find((e) =>
      e.querySelector('.item-title')?.textContent?.includes(t)
    );
    const b = [...(row?.querySelectorAll('button') || [])].find((x) => x.textContent.includes('开始'));
    b?.click();
    return !!b;
  }, title);

const openItemDetail = (title) =>
  page.evaluate((t) => {
    const row = [...document.querySelectorAll('.item-row')].find((e) =>
      e.querySelector('.item-title')?.textContent?.includes(t)
    );
    const m = row?.querySelector('.item-main');
    m?.click();
    return !!m;
  }, title);

const clickModalFoot = (label) =>
  page.evaluate((l) => {
    const b = [...document.querySelectorAll('.modal-foot button')].find((x) => x.textContent.includes(l));
    b?.click();
    return !!b;
  }, label);

const clickText = (scope, label) =>
  page.evaluate(
    (sc, l) => {
      const b = [...document.querySelectorAll(sc)].find((x) => x.textContent.trim().includes(l));
      b?.click();
      return !!b;
    },
    scope,
    label
  );

// 用真实鼠标事件点击（带用户激活，剪贴板 API 才能成功），用于设置页文件夹卡片
const clickCardBtn = async (label) => {
  const info = await page.evaluate((l) => {
    const b = [...document.querySelectorAll('#local-folder-card button')].find((x) => x.textContent.trim().includes(l));
    if (!b) return { found: false };
    b.scrollIntoView({ block: 'center' });
    const r = b.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    return { found: true, cx, cy };
  }, label);
  if (!info.found) return false;
  await page.mouse.click(info.cx, info.cy);
  await sleep(450);
  return true;
};

const closeAnyModal = async () => {
  await page.evaluate(() => {
    document.querySelector('.modal-head button[aria-label="关闭"]')?.click();
  });
  await sleep(300);
};

// ============ 准备测试数据 ============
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
    {
      id: 'S',
      parentId: null,
      name: '清单1测试集',
      color: '#4a6fa5',
      icon: '📘',
      createdAt: NOW,
      childKind: 'item',
      doneAt: null
    }
  ],
  items: [
    mkItem('cue', '计时达成目标', { order: 0, targetMinutes: 1, pomoMinutes: 0.03 }),
    mkItem('mix', '混合达成目标', {
      order: 1,
      mode: 'mixed',
      targetMinutes: 1,
      pomoMinutes: 0.5,
      tasks: [
        { id: 'ta', title: '任务甲' },
        { id: 'tb', title: '任务乙' }
      ]
    }),
    mkItem('plain', '未计时目标', {
      order: 2,
      mode: 'task',
      targetMinutes: 1,
      tasks: [{ id: 'tc', title: '任务丙' }]
    })
  ],
  records: [mkFocus('f-cue', 'cue', 57), mkFocus('f-mix', 'mix', 60)],
  settings: {
    theme: 'office',
    mode: 'light',
    focusMinutes: 1,
    breakMinutes: 0.05,
    sound: true,
    notify: true,
    showCreatedAt: true,
    autoNextPomodoro: true,
    dataFolderPath: '%USERPROFILE%\\Documents\\StudyPlan'
  },
  timer: null
};

await page.goto(BASE + '/#/today', { waitUntil: 'networkidle2' });
await sleep(600);
await writeData(seed);
await reload('today');

// ================= 一、手动开始 → 开始音；到点达标 → 只响达成音、不返回 =================
await resetCues();
const started = await clickRowStart('计时达成目标');
await sleep(450);
let log = await cueLog();
check('开始计时后立即播放开始提示音（A5→E6 两个短促上行 sine 音）', started && eq(freqs(log), START) && log.every((e) => e.type === 'sine'), JSON.stringify(log));
check('开始计时不触发系统通知（只有提示音）', (await notifyLog()).length === 0);

// 等本段 2 秒专注到点：累计 57+2=59 未达标 → 自动进入休息
const break1 = await waitFor(async () => {
  const s = await storeNow();
  return s && s.timer && s.timer.phase === 'break' && s.timer.chained === true ? s : null;
}, 6000, 50);
check('第一段专注到点后自动进入休息（chained 衔接）', !!break1, break1 ? JSON.stringify(break1.timer) : 'timeout');
// 等休息 3 秒结束 → 自动开始下一段（剩余 1 秒，缩短）
const focus2 = await waitFor(async () => {
  const s = await storeNow();
  return s && s.timer && s.timer.phase === 'focus' && s.timer.chained === true && s.timer.durationSec === 1 ? s : null;
}, 7000, 50);
check('休息结束自动开始下一段专注并把末段缩短到剩余 1 秒', !!focus2, focus2 ? JSON.stringify(focus2.timer) : 'timeout');

// 记录日志位置：开始音 2 条 + 休息开始音（延后）2 条 + 休息结束音 3 条
const cueLenBeforeGoal = (await cueLog()).length;
const notesBeforeGoal = (await notifyLog()).length;
// 1 秒末段到点 → 达标（60 秒）：应只播达成音，不叠响段结束音，且照常进入休息
const doneBreak = await waitFor(async () => {
  const s = await storeNow();
  return s &&
    s.timer &&
    s.timer.phase === 'break' &&
    s.timer.auto === true &&
    s.records.some((r) => r.itemId === 'cue' && r.kind === 'done' && r.periodKey === TODAY)
    ? s
    : null;
}, 6000, 40);
check('末段到点达标后不自动返回，照常进入休息并保留计时器', !!doneBreak, doneBreak ? JSON.stringify(doneBreak.timer) : 'timeout');
await sleep(280); // 达成音 8 个音同步创建；休息段开始音延后 1.5s
log = await cueLog();
// 末段专注开始时有延后的开始音（2 个音），随后才是达成音（8 个音）；达标瞬间不应出现段结束音（3 个音）
const goalDelta = log.slice(cueLenBeforeGoal);
const goalNotes = goalDelta.slice(-8);
const goalPrefix = goalDelta.slice(0, -8);
check(
  '专注到点恰好达标时只播放目标达成音（上行四连音连响两遍、triangle），不叠响段结束音',
  eq(freqs(goalNotes), GOAL) &&
    goalNotes.every((e) => e.type === 'triangle') &&
    (goalPrefix.length === 0 || eq(freqs(goalPrefix), START)),
  JSON.stringify(goalDelta.map((e) => `${e.freq}/${e.type}`))
);
const goalEndIdx = log.length;
const focusRecs = doneBreak ? doneBreak.records.filter((r) => r.itemId === 'cue' && r.kind === 'focus') : [];
check(
  '专注记录累计 57 + 2 + 1 = 60 秒，done 记录只生成 1 条',
  focusRecs.reduce((n, r) => n + (r.seconds || 0), 0) === 60 &&
    doneBreak.records.filter((r) => r.itemId === 'cue' && r.kind === 'done').length === 1,
  JSON.stringify(focusRecs.map((r) => r.seconds))
);
let notes = await notifyLog();
const notesSinceGoal = notes.slice(notesBeforeGoal);
check(
  '目标达成时弹出系统通知「目标已达成」（独立 tag，提示计时仍在继续）',
  notesSinceGoal.some((n) => n.title === '目标已达成' && n.tag === 'study-goal' && n.body.includes('计时仍在继续')),
  JSON.stringify(notesSinceGoal)
);
check(
  '到点达标的那次不再发「专注结束」通知（由达成通知取代）',
  notesSinceGoal.length > 0 && !notesSinceGoal.some((n) => n.title === '专注结束' || n.title === '休息结束'),
  JSON.stringify(notesSinceGoal.map((n) => n.title))
);

const breakDom = await page.evaluate(() => ({
  modalOpen: !!document.querySelector('.modal'),
  title: document.querySelector('.modal-title')?.textContent?.trim() || '',
  badge: document.querySelector('.timer-cont-badge')?.textContent || '',
  cont: document.querySelector('.timer-cont')?.textContent || '',
  contDone: !!document.querySelector('.timer-cont.is-done'),
  foot: [...document.querySelectorAll('.modal-foot button')].map((b) => b.textContent.trim())
}));
check(
  '达标后的弹层：休息中、高亮「目标已达标」、提示计时继续，不再出现「自动返回」',
  breakDom.modalOpen &&
    breakDom.title === '休息中' &&
    breakDom.contDone &&
    breakDom.badge === '目标已达标' &&
    breakDom.cont.includes('计时仍在继续') &&
    !/返回/.test(breakDom.cont) &&
    !/自动结束|自动返回/.test(breakDom.cont),
  JSON.stringify(breakDom)
);
check(
  '达标后的弹层按钮：跳过休息并继续 + 结束计时',
  breakDom.foot.some((t) => t.includes('跳过休息并继续')) && breakDom.foot.includes('结束计时') && !breakDom.foot.includes('放弃本段'),
  JSON.stringify(breakDom.foot)
);

// 自动衔接休息：延后约 1.5s 响起开始音
const breakStartCue = await waitFor(async () => {
  const l = await cueLog();
  return l.length >= goalEndIdx + 2 && eq(freqs(l.slice(goalEndIdx, goalEndIdx + 2)), START) ? l : null;
}, 3000, 40);
check('自动衔接进入休息时延后播放开始音（与达成音错开）', !!breakStartCue, breakStartCue ? JSON.stringify(freqs(breakStartCue).slice(cueLenBeforeGoal)) : 'timeout');

// 休息结束 → 仍自动开始下一段专注（完整 2 秒），不再因达标停止；随后有结束音 + 延后开始音
const loopFocus = await waitFor(async () => {
  const s = await storeNow();
  return s &&
    s.timer &&
    s.timer.phase === 'focus' &&
    s.timer.auto === true &&
    s.timer.chained === true &&
    s.timer.durationSec === 2 &&
    typeof s.timer.startedAt === 'number' &&
    s.records.filter((r) => r.itemId === 'cue' && r.kind === 'done').length === 1
    ? s
    : null;
}, 7000, 40);
check('达标后休息结束仍自动开始下一段专注（完整 2 秒），不会自动停止', !!loopFocus, loopFocus ? JSON.stringify(loopFocus.timer) : 'timeout');
const endThenStart = await waitFor(async () => {
  const l = freqs(await cueLog());
  return l.length >= 5 && eq(l.slice(-5), [...END, ...START]) ? l : null;
}, 3500, 40);
check('休息到点响三声段结束音，随后延后响下一段开始音', !!endThenStart, endThenStart ? JSON.stringify(endThenStart.slice(-7)) : 'timeout');
const focusDom = await page.evaluate(() => ({
  title: document.querySelector('.modal-title')?.textContent?.trim() || '',
  cont: document.querySelector('.timer-cont')?.textContent || '',
  contDone: !!document.querySelector('.timer-cont.is-done'),
  rowDone: [...document.querySelectorAll('.item-row')].some(
    (e) => e.querySelector('.item-title')?.textContent?.includes('计时达成目标') && e.classList.contains('is-done')
  )
}));
check(
  '达标后下一段专注弹层仍显示「目标已达标」，目标行显示已完成',
  focusDom.title === '专注中' && focusDom.contDone && focusDom.cont.includes('目标已达标') && !/返回/.test(focusDom.cont) && focusDom.rowDone,
  JSON.stringify(focusDom)
);
await page.screenshot({ path: path.join(ROOT, '.shots', 'v6-done-focus.png') });
await clickModalFoot('结束计时');
await sleep(300);
let d = await storeNow();
check(
  '「结束计时」可随时手动停止连续循环，done 记录保留',
  d.timer === null && d.records.filter((r) => r.itemId === 'cue' && r.kind === 'done').length === 1,
  JSON.stringify(d.timer)
);

// ================= 二、混合模式：暂停/继续提示音；勾完最后一项任务触发达成音（不中断计时） =================
await sleep(1250); // 等可能残留的延后开始音过去
await resetCues();
const mixStart = await clickRowStart('混合达成目标');
await sleep(420);
log = await cueLog();
check('手动开始混合模式目标：立即播放开始音', mixStart && eq(freqs(log), START), JSON.stringify(freqs(log)));

let before = (await cueLog()).length;
await clickModalFoot('暂停');
await sleep(350);
log = await cueLog();
check('暂停计时不播放提示音', log.length === before, `${before} -> ${log.length}`);

before = log.length;
await clickModalFoot('继续');
await sleep(380);
log = await cueLog();
check('暂停后继续：立即播放开始音', eq(freqs(log.slice(before)), START), JSON.stringify(freqs(log.slice(before))));

// 再暂停，关闭弹层，进入目标详情逐项勾选任务
await clickModalFoot('暂停');
await sleep(250);
await closeAnyModal();
await openItemDetail('混合达成目标');
await sleep(500);
const mixBefore = await page.evaluate(() => ({
  inline: document.querySelector('.timer-cont-inline')?.textContent || '',
  badge: document.querySelector('.timer-cont-inline .timer-cont-badge')?.textContent || '',
  footerBtn: [...document.querySelectorAll('.modal button')].map((b) => b.textContent.trim()).find((t) => t.includes('结束计时')) || ''
}));
check(
  '未达标时详情面板显示「连续番茄」与自动衔接说明',
  mixBefore.badge === '连续番茄' && mixBefore.inline.includes('达标前自动衔接下一段专注') && !/返回/.test(mixBefore.inline),
  JSON.stringify(mixBefore)
);
check('详情面板停止按钮为「结束计时」', mixBefore.footerBtn.includes('结束计时'), mixBefore.footerBtn);

before = (await cueLog()).length;
await page.evaluate(() => {
  [...document.querySelectorAll('.modal .task-item')].find((e) => e.textContent.includes('任务甲'))?.click();
});
await sleep(350);
log = await cueLog();
d = await storeNow();
check('只勾选部分任务（未达标）：不播放达成音', log.length === before && d.timer && d.timer.phase === 'focus', `${before} -> ${log.length}`);

before = log.length;
await resetCues();
await page.evaluate(() => {
  [...document.querySelectorAll('.modal .task-item')].find((e) => e.textContent.includes('任务乙'))?.click();
});
await sleep(420);
log = await cueLog();
d = await storeNow();
check(
  '混合模式勾完最后一项任务且时长达标：立即播放目标达成音（四连音连响两遍）',
  eq(freqs(log), GOAL) && log.every((e) => e.type === 'triangle'),
  JSON.stringify(log.map((e) => e.freq))
);
notes = await notifyLog();
check(
  '混合模式达成弹出「目标已达成」通知',
  notes.some((n) => n.title === '目标已达成' && n.tag === 'study-goal'),
  JSON.stringify(notes)
);
check('达标时计时器没有被直接退出（仍保留 focus 计时，等待手动结束）', !!d.timer && d.timer.phase === 'focus' && d.timer.itemId === 'mix', JSON.stringify(d.timer));
const mixDone = await page.evaluate(() => ({
  inlineDone: !!document.querySelector('.timer-cont-inline.is-done'),
  badge: document.querySelector('.timer-cont-inline .timer-cont-badge')?.textContent || '',
  inline: document.querySelector('.timer-cont-inline')?.textContent || '',
  mixOk: !!document.querySelector('.mix-state.ok')
}));
check(
  '详情面板达标后高亮「目标已达标 / 计时仍在继续」，不出现「返回」',
  mixDone.inlineDone && mixDone.badge === '目标已达标' && mixDone.inline.includes('计时仍在继续') && !/返回/.test(mixDone.inline) && mixDone.mixOk,
  JSON.stringify(mixDone)
);
check('混合模式达标只生成一条 done 记录', d.records.filter((r) => r.itemId === 'mix' && r.kind === 'done').length === 1);
await page.screenshot({ path: path.join(ROOT, '.shots', 'v6-mix-done.png') });

await clickText('.modal button', '结束计时');
await sleep(350);
d = await storeNow();
check('详情面板「结束计时」可停止计时', d.timer === null, JSON.stringify(d.timer));
await closeAnyModal();

// ================= 三、未在计时时完成任务：不播放达成音 =================
await resetCues();
await openItemDetail('未计时目标');
await sleep(450);
await page.evaluate(() => {
  document.querySelector('.modal .task-item')?.click();
});
await sleep(450);
log = await cueLog();
d = await storeNow();
check(
  '没有计时时勾选任务达标：不播放达成音、不弹达成通知',
  d.records.some((r) => r.itemId === 'plain' && r.kind === 'done') && log.length === 0 && !(await notifyLog()).some((n) => n.title === '目标已达成'),
  `cues=${log.length} done=${d.records.filter((r) => r.itemId === 'plain' && r.kind === 'done').length}`
);
await closeAnyModal();

// ================= 四、设置页：打开数据文件夹按钮、路径可改、bat 小工具 =================
await page.evaluate(() => {
  location.hash = '#/settings';
});
await sleep(700);

// 注入系统文件夹选择器 → 返回 OPFS 测试目录
await page.evaluate(async (dirName) => {
  Object.defineProperty(window, 'showDirectoryPicker', {
    configurable: true,
    writable: true,
    value: async () => {
      const root = await navigator.storage.getDirectory();
      return await root.getDirectoryHandle(dirName, { create: true });
    }
  });
}, DIRNAME);

const readOpfs = (rel) =>
  page.evaluate(
    async ([name, rel]) => {
      try {
        const root = await navigator.storage.getDirectory();
        let h = await root.getDirectoryHandle(name);
        const parts = rel.split('/');
        for (let i = 0; i < parts.length - 1; i++) h = await h.getDirectoryHandle(parts[i]);
        const fh = await h.getFileHandle(parts[parts.length - 1]);
        const f = await fh.getFile();
        return { text: await f.text(), size: f.size };
      } catch {
        return null;
      }
    },
    [DIRNAME, rel]
  );

const listOpfsRoot = () =>
  page.evaluate(async (name) => {
    try {
      const root = await navigator.storage.getDirectory();
      const h = await root.getDirectoryHandle(name);
      const names = [];
      for await (const [n] of h.entries()) names.push(n);
      return names.sort();
    } catch {
      return [];
    }
  }, DIRNAME);

const folderInit = await page.evaluate(() => {
  const card = document.querySelector('#local-folder-card');
  return {
    text: card?.textContent || '',
    pathValue: document.querySelector('#data-folder-path')?.value || '',
    btns: [...(card?.querySelectorAll('button') || [])].map((b) => b.textContent.trim())
  };
});
check(
  '设置卡片初始即显示「打开数据文件夹」按钮与可编辑路径（默认 %USERPROFILE%\\\\Documents\\\\StudyPlan）',
  folderInit.btns.includes('打开数据文件夹') && folderInit.pathValue === '%USERPROFILE%\\Documents\\StudyPlan',
  JSON.stringify({ btns: folderInit.btns, path: folderInit.pathValue })
);
check(
  '卡片包含 bat 说明与该文件名',
  folderInit.text.includes('打开数据文件夹.bat') && folderInit.text.includes('资源管理器') && folderInit.text.includes('%USERPROFILE%'),
  folderInit.text.slice(0, 80)
);

const lastClip = () => page.evaluate(() => (window.__clipLog || []).slice(-1)[0] || '');
// 尚未连接时点「打开数据文件夹」：复制默认路径 + toast 提示（真实鼠标点击）
await clickCardBtn('打开数据文件夹');
let toast = await page.evaluate(() => document.querySelector('.toast')?.textContent || '');
let clip = await lastClip();
check(
  '点击「打开数据文件夹」复制默认路径并提示粘贴到资源管理器地址栏',
  clip === '%USERPROFILE%\\Documents\\StudyPlan' &&
    toast === '已复制数据文件夹路径：%USERPROFILE%\\Documents\\StudyPlan（粘贴到文件资源管理器地址栏回车即可打开）',
  JSON.stringify({ clip, toast })
);
// 剪贴板不可用时的降级：弹出可手动复制的路径弹窗
await page.evaluate(() => {
  window.__clipMode = 'fail';
});
await clickCardBtn('打开数据文件夹');
await sleep(250);
const manual = await page.evaluate(() => {
  const el = document.querySelector('#manual-folder-path');
  return {
    shown: !!el,
    path: el?.textContent || '',
    note: el?.closest('.modal')?.textContent || ''
  };
});
check(
  '剪贴板不可用时弹出降级弹窗，展示可复制的路径与手动复制说明',
  manual.shown && manual.path === '%USERPROFILE%\\Documents\\StudyPlan' && manual.note.includes('手动复制') && manual.note.includes('地址栏'),
  JSON.stringify({ shown: manual.shown, path: manual.path })
);
await page.evaluate(() => {
  window.__clipMode = 'ok';
  document.querySelector('#manual-folder-path')?.closest('.modal')?.querySelector('.modal-head button[aria-label="关闭"]')?.click();
});
await sleep(300);

// 连接 OPFS 模拟文件夹
await clickCardBtn('选择数据文件夹');
const connected = await waitFor(
  () => page.evaluate(() => document.querySelector('.folder-state')?.textContent?.includes('已连接')),
  6000,
  80
);
check('连接数据文件夹成功', !!connected);
const rootNames = await listOpfsRoot();
check('连接后文件夹根目录自动生成「打开数据文件夹.bat」', rootNames.includes('打开数据文件夹.bat'), JSON.stringify(rootNames));
const bat = await readOpfs('打开数据文件夹.bat');
check(
  'bat 内容为 @echo off + start "" "%~dp0"（CRLF）',
  !!bat && bat.text === '@echo off\r\nstart "" "%~dp0"\r\n',
  bat ? JSON.stringify(bat.text) : 'missing'
);
await sleep(500);
const mainSaved = await readOpfs('study-plan-data.json');
let mainObj = null;
try {
  mainObj = mainSaved ? JSON.parse(mainSaved.text) : null;
} catch {
  mainObj = null;
}
check(
  '连接后主数据文件正常写入（信封结构含完整数据）',
  !!mainObj && !!mainObj.data && Array.isArray(mainObj.data.items) && mainObj.data.items.length >= 3 && Array.isArray(mainObj.data.nodes),
  mainSaved ? `${mainSaved.size} bytes items=${mainObj && mainObj.data && mainObj.data.items ? mainObj.data.items.length : '?'}` : 'missing'
);

// 自定义路径：修改 → 持久化 → 按钮复制自定义路径
const setPath = async (val) => {
  await page.evaluate((v) => {
    const el = document.querySelector('#data-folder-path');
    if (!el) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, val);
};
const customPath = 'D:\\MyStudy\\PlanData';
await setPath(customPath);
await sleep(400);
d = await storeNow();
check('编辑路径写入设置', d.settings.dataFolderPath === customPath, d.settings.dataFolderPath);
await sleep(600);
await reload('settings');
const afterReload = await page.evaluate(() => ({
  path: document.querySelector('#data-folder-path')?.value || '',
  connected: document.querySelector('.folder-state')?.textContent || ''
}));
check('刷新后自定义路径保持', afterReload.path === customPath, afterReload.path);
await page.evaluate(() => {
  window.__clipLog = [];
});
await clickCardBtn('打开数据文件夹');
clip = await lastClip();
toast = await page.evaluate(() => document.querySelector('.toast')?.textContent || '');
check(
  '「打开数据文件夹」复制修改后的路径并提示',
  clip === customPath && toast.includes(customPath) && toast.includes('已复制数据文件夹路径'),
  JSON.stringify({ clip, toast })
);

// 清空失焦 → 回填默认路径
await setPath('');
await sleep(200);
await page.evaluate(() => {
  const el = document.querySelector('#data-folder-path');
  el?.focus();
  el?.blur();
});
await sleep(350);
const restored = await page.evaluate(() => document.querySelector('#data-folder-path')?.value || '');
check('路径清空后失焦自动回填默认路径', restored === '%USERPROFILE%\\Documents\\StudyPlan', restored);
await page.screenshot({ path: path.join(ROOT, '.shots', 'v6-settings-folder.png') });

// ================= 五、移动端 390×844：布局与降级说明 =================
const mobile = await browser.newPage();
await mobile.setUserAgent(
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
);
await mobile.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
const mErrs = [];
mobile.on('pageerror', (e) => mErrs.push(e.message));
await mobile.evaluateOnNewDocument(() => {
  try {
    Object.defineProperty(window, 'showDirectoryPicker', { configurable: true, writable: true, value: undefined });
  } catch {
    /* ignore */
  }
});
await mobile.goto(BASE + '/#/today', { waitUntil: 'networkidle2' });
await sleep(1000);
const mToday = await mobile.evaluate(() => {
  const tab = document.querySelector('.tabbar');
  const side = document.querySelector('.sidebar');
  return {
    tabDisplay: tab ? getComputedStyle(tab).display : 'none',
    sideDisplay: side ? getComputedStyle(side).display : 'none',
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
    rows: document.querySelectorAll('.item-row').length
  };
});
check(
  '移动端今日页：底部导航显示、侧栏隐藏、无横向溢出且有目标行',
  mToday.tabDisplay !== 'none' && mToday.sideDisplay === 'none' && mToday.scrollW <= mToday.innerW + 1 && mToday.rows >= 3,
  JSON.stringify(mToday)
);
await mobile.evaluate(() => {
  [...document.querySelectorAll('.tabbar .tab')].find((b) => b.textContent.includes('设置'))?.click();
});
await sleep(800);
const mSettings = await mobile.evaluate(() => {
  const card = document.querySelector('#local-folder-card');
  return {
    card: card?.textContent || '',
    hasPickBtn: !!card && [...card.querySelectorAll('button')].some((b) => b.textContent.includes('选择数据文件夹')),
    hasPathInput: !!document.querySelector('#data-folder-path'),
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
    tabDisplay: getComputedStyle(document.querySelector('.tabbar')).display
  };
});
check(
  '移动端设置页：本地文件夹卡片显示「不支持自动写入」降级说明，不显示无效按钮/路径框',
  mSettings.card.includes('当前浏览器不支持自动写入本地文件夹') &&
    mSettings.card.includes('IndexedDB') &&
    !mSettings.hasPickBtn &&
    !mSettings.hasPathInput,
  mSettings.card.slice(0, 90)
);
check(
  '移动端设置页无横向溢出且保留底部导航',
  mSettings.scrollW <= mSettings.innerW + 1 && mSettings.tabDisplay !== 'none',
  `${mSettings.scrollW}/${mSettings.innerW}`
);
await mobile.screenshot({ path: path.join(ROOT, '.shots', 'v6-mobile-settings.png') });
await mobile.close();

// ================= 六、README / 截图 / 技术文档 =================
const readme = fs.readFileSync(path.join(PROJECT_ROOT, 'README.md'), 'utf8');
const tech = fs.readFileSync(path.join(PROJECT_ROOT, 'docs', 'TECHNICAL.md'), 'utf8');
check(
  'README 含移动端安装章节（Android Chrome/Edge、iPhone Safari、HTTPS 部署、添加到主屏幕）',
  readme.includes('方式四') &&
    readme.includes('Android') &&
    readme.includes('Chrome / Edge') &&
    readme.includes('iPhone') &&
    readme.includes('Safari') &&
    readme.includes('安装应用') &&
    readme.includes('添加到主屏幕') &&
    readme.includes('HTTPS') &&
    readme.includes('GitHub Pages'),
  ''
);
check(
  'README 说明移动端能力差异（不支持本地文件夹、用导出 JSON 备份、毛玻璃可关闭）',
  readme.includes('不支持自动写入本机文件夹') && readme.includes('导出 JSON') && readme.includes('毛玻璃'),
  ''
);
check(
  'README 引用 docs/screenshots/timer-focus.png 且图片文件存在',
  readme.includes('![专注计时窗') &&
    readme.includes('docs/screenshots/timer-focus.png') &&
    fs.existsSync(path.join(PROJECT_ROOT, 'docs', 'screenshots', 'timer-focus.png')) &&
    fs.statSync(path.join(PROJECT_ROOT, 'docs', 'screenshots', 'timer-focus.png')).size > 500000,
  ''
);
const localUser = (process.env.USERNAME || '').trim();
const userLeak =
  localUser.length >= 3 &&
  new RegExp(localUser.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(readme);
const usersDir = 'C:' + String.fromCharCode(92) + 'Users' + String.fromCharCode(92);
const absLeakRe = new RegExp(
  usersDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?!<你的用户名>)',
  'i'
);
check(
  'README 不含个人用户名 / 个人绝对目录（允许 C:\\Users\\<你的用户名> 占位写法）',
  !userLeak && !absLeakRe.test(readme),
  userLeak ? 'contains local username' : ''
);
check(
  'README 使用「结束计时」并移除旧提示与旧循环描述',
  readme.includes('结束计时') &&
    !readme.includes('放弃本段') &&
    !readme.includes('本段结束后自动返回') &&
    !readme.includes('直到目标达标才结束返回'),
  ''
);
check(
  'README 说明连续番茄不自动退出与三类提示音',
  readme.includes('不会因为目标达标而自动退出') &&
    readme.includes('开始计时') &&
    readme.includes('目标达成') &&
    readme.includes('四连音'),
  ''
);
check(
  'README 说明打开数据文件夹按钮与「打开数据文件夹.bat」',
  readme.includes('打开数据文件夹.bat') &&
    readme.includes('复制路径') &&
    readme.includes('文件资源管理器'),
  ''
);
check(
  '技术文档已同步 TimerCues / 三类提示音 / bat / 截图目录 / v6 测试',
  tech.includes('TimerCues') &&
    tech.includes('playStartCue') &&
    tech.includes('playGoalCue') &&
    tech.includes('打开数据文件夹.bat') &&
    tech.includes('docs/screenshots/') &&
    tech.includes('v6-checklist1.mjs'),
  ''
);

check('全流程无页面运行时错误', errs.length === 0, errs.slice(0, 3).join(' | '));
check('移动端无页面运行时错误', mErrs.length === 0, mErrs.slice(0, 3).join(' | '));

const passed = results.filter(Boolean).length;
console.log(`\n结果：${passed}/${results.length} 项通过`);
await browser.close();
process.exit(passed === results.length ? 0 : 1);
