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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (n, ok, extra = '') => {
  results.push(ok);
  console.log((ok ? 'PASS · ' : 'FAIL · ') + n + (extra ? ' · ' + extra : ''));
};

const pad = (n) => (n < 10 ? '0' + n : '' + n);
const dk = (dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
const NOW = Date.now();
const TODAY = dk(new Date(NOW));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: path.join(ROOT, '.t-v3-' + Date.now()),
  args: ['--no-first-run', '--disable-gpu', '--hide-scrollbars']
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 980 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 160));
});

const storeNow = () =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('study-plan-db', 1);
        r.onupgradeneeded = () => {
          if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv');
        };
        r.onsuccess = () => {
          const tx = r.result.transaction('kv', 'readonly');
          const q = tx.objectStore('kv').get('app-data');
          q.onsuccess = () => res(q.result);
        };
      })
  );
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
        };
      }),
    data
  );
const reload = async (hash = '/') => {
  // 只改 hash 不会重新加载数据，这里强制刷新一次
  await page.goto(`${BASE}/#${hash}`, { waitUntil: 'networkidle2' });
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(900);
};
const go = async (hash) => {
  await page.goto(`${BASE}/#${hash}`, { waitUntil: 'networkidle2' });
  await sleep(700);
};

const openTile = async (name) => {
  await page.evaluate((n) => {
    const t = [...document.querySelectorAll('.tile')].find((e) => e.querySelector('.tile-name')?.textContent?.trim() === n);
    t?.click();
  }, name);
  await sleep(500);
};
const tileDone = async (name) => {
  await page.evaluate((n) => {
    const t = [...document.querySelectorAll('.tile')].find((e) => e.querySelector('.tile-name')?.textContent?.trim() === n);
    t?.querySelector('.tile-done')?.click();
  }, name);
  await sleep(550);
};
const tileInfo = (name) =>
  page.evaluate((n) => {
    const t = [...document.querySelectorAll('.tile')].find((e) => e.querySelector('.tile-name')?.textContent?.trim() === n);
    if (!t) return null;
    return {
      cls: t.className,
      tag: t.querySelector('.tile-tag')?.textContent?.trim() || '',
      doneLabel: t.querySelector('.tile-done')?.textContent?.trim() || '',
      doneOn: t.querySelector('.tile-done')?.classList.contains('on') || false
    };
  }, name);
const rowOf = (title) =>
  page.evaluate((t) => {
    const row = [...document.querySelectorAll('.item-row')].find((e) => e.querySelector('.item-title')?.textContent?.includes(t));
    if (!row) return null;
    return {
      done: row.classList.contains('is-done'),
      hasCheck: !!row.querySelector('.row-check'),
      checkOn: row.querySelector('.row-check')?.classList.contains('on') || false,
      hasDetailBtn: [...row.querySelectorAll('button')].some((b) => b.textContent.trim() === '详情'),
      text: row.textContent.replace(/\s+/g, ' ')
    };
  }, title);
const clickRowCheck = async (title) => {
  const ok = await page.evaluate((t) => {
    const row = [...document.querySelectorAll('.item-row')].find((e) => e.querySelector('.item-title')?.textContent?.includes(t));
    const b = row?.querySelector('.row-check');
    b?.click();
    return !!b;
  }, title);
  await sleep(450);
  return ok;
};
const openSheetByRow = async (title) => {
  const ok = await page.evaluate((t) => {
    const row = [...document.querySelectorAll('.item-row')].find((e) => e.querySelector('.item-title')?.textContent?.includes(t));
    row?.querySelector('.item-main')?.click();
    return !!row;
  }, title);
  await sleep(450);
  return ok;
};
const sheet = () =>
  page.evaluate(() => {
    const m = document.querySelector('.modal');
    if (!m) return null;
    return {
      text: m.textContent.replace(/\s+/g, ' '),
      buttons: [...m.querySelectorAll('button')].map((b) => b.textContent.trim()).filter(Boolean),
      clock: m.querySelector('.timer-clock')?.textContent?.trim() || null,
      clockSize: m.querySelector('.timer-clock')
        ? parseFloat(getComputedStyle(m.querySelector('.timer-clock')).fontSize)
        : 0
    };
  });
const closeSheet = async () => {
  await page.evaluate(() => document.querySelector('.modal-head button')?.click());
  await sleep(350);
};
const todayCount = () => page.evaluate(() => document.querySelectorAll('.item-row').length);
const toastText = () => page.evaluate(() => document.querySelector('.toast')?.textContent || '');

// ---------------- 演示数据 ----------------
// A（分组）→ B（放目标）→ b1 番茄 / b2 混合（时长达标、任务缺 1）/ b3 混合（任务全勾、时长未达）
// C（放目标）→ c1 纯任务
await reload();
const seed = {
  version: 2,
  nodes: [
    { id: 'A', parentId: null, name: '课程A', color: '#4a6fa5', icon: '📘', createdAt: NOW, childKind: 'node', doneAt: null },
    { id: 'B', parentId: 'A', name: '章节B', color: '#5b8c85', icon: '📗', createdAt: NOW, childKind: 'item', doneAt: null },
    { id: 'C', parentId: null, name: '独立C', color: '#c08552', icon: '📙', createdAt: NOW, childKind: 'item', doneAt: null }
  ],
  items: [
    {
      id: 'b1', setId: 'B', title: '番茄目标', content: '', scope: 'daily', dueDate: null,
      mode: 'timer', targetMinutes: 25, pomoMinutes: 0, tasks: [], order: 0, createdAt: NOW
    },
    {
      id: 'b2', setId: 'B', title: '混合目标一', content: '', scope: 'daily', dueDate: null,
      mode: 'mixed', targetMinutes: 1, pomoMinutes: 0,
      tasks: [{ id: 'm1', title: '任务一' }, { id: 'm2', title: '任务二' }], order: 1, createdAt: NOW
    },
    {
      id: 'b3', setId: 'B', title: '混合目标二', content: '', scope: 'daily', dueDate: null,
      mode: 'mixed', targetMinutes: 10, pomoMinutes: 0,
      tasks: [{ id: 'n1', title: '唯一任务' }], order: 2, createdAt: NOW
    },
    {
      id: 'c1', setId: 'C', title: '纯任务目标', content: '', scope: 'daily', dueDate: null,
      mode: 'task', targetMinutes: 25, pomoMinutes: 0,
      tasks: [{ id: 'x1', title: '抄写' }], order: 0, createdAt: NOW
    }
  ],
  records: [
    { id: 'rf1', ts: NOW - 90000, date: TODAY, periodKey: TODAY, setId: 'B', itemId: 'b2', kind: 'focus', seconds: 120 },
    { id: 'rt1', ts: NOW - 60000, date: TODAY, periodKey: TODAY, setId: 'B', itemId: 'b2', kind: 'task', taskId: 'm1' },
    { id: 'rt2', ts: NOW - 30000, date: TODAY, periodKey: TODAY, setId: 'B', itemId: 'b3', kind: 'task', taskId: 'n1' }
  ],
  settings: { theme: 'office', mode: 'light', focusMinutes: 25, breakMinutes: 5, sound: false, notify: false, showCreatedAt: true },
  timer: null
};
await writeData(seed);
await reload('/today');

// ---------------- 一、行内交互 ----------------
check('今日页展示 4 个目标', (await todayCount()) === 4, String(await todayCount()));

const c1 = await rowOf('纯任务目标');
check('行内不再有「详情」按钮', !!c1 && c1.hasDetailBtn === false);
check('行内有完成按钮', !!c1 && c1.hasCheck);

await clickRowCheck('纯任务目标');
let d = await storeNow();
const c1Manual = d.records.filter((r) => r.itemId === 'c1' && r.kind === 'manual');
check('点行内完成即标记完成', c1Manual.length === 1, `manual=${c1Manual.length}`);
check('点完成不会打开详情弹窗', (await page.$('.modal')) === null);
const c1After = await rowOf('纯任务目标');
check('行内完成按钮变为已选态', c1After.checkOn && c1After.done);

await clickRowCheck('纯任务目标');
d = await storeNow();
check(
  '再点一次可撤销完成',
  d.records.filter((r) => r.itemId === 'c1' && r.kind === 'manual').length === 0,
  `manual=${d.records.filter((r) => r.itemId === 'c1' && r.kind === 'manual').length}`
);

const opened = await openSheetByRow('纯任务目标');
check('点整行仍能打开详情', opened && !!(await page.$('.modal')));
const s0 = await sheet();
check('详情底部不再有重复的暂停按钮', s0.buttons.filter((b) => b === '暂停').length === 0, s0.buttons.join('|'));
await closeSheet();

// ---------------- 二、集合完成状态 ----------------
await go('/plans');
const tileC0 = await tileInfo('独立C');
check('集合卡片上有「完成」按钮', !!tileC0 && tileC0.doneLabel.includes('完成') && !tileC0.doneOn, tileC0?.doneLabel);

await tileDone('独立C');
d = await storeNow();
const nodeC = d.nodes.find((n) => n.id === 'C');
check('点击卡片按钮写入完成时间', typeof nodeC.doneAt === 'number', String(nodeC?.doneAt));
const tileC1 = await tileInfo('独立C');
check('卡片切换为已完成外观', tileC1.cls.includes('is-done') && tileC1.doneOn, tileC1.cls);
check('卡片标注不再提醒', tileC1.tag.includes('已完成'), tileC1.tag);
check('点完成按钮不会进入集合', (await page.evaluate(() => document.querySelector('.page-title')?.textContent)) === '学习计划集');

await reload('/today');
check('已完成的集合，其下目标从今日页移除', (await todayCount()) === 3, String(await todayCount()));
const strip = await page.evaluate(() => document.querySelector('.done-strip')?.textContent?.replace(/\s+/g, ' ') || '');
check('今日页展示已完成计划集条', strip.includes('独立C') && strip.includes('已完成'), strip.slice(0, 60));

await page.evaluate(() => {
  [...document.querySelectorAll('.done-chip')].find((b) => b.textContent.includes('独立C'))?.click();
});
await sleep(600);
d = await storeNow();
check('条上点一下可恢复提醒', !d.nodes.find((n) => n.id === 'C').doneAt && (await todayCount()) === 4, String(await todayCount()));

// ---------------- 三、祖先完成 ----------------
await go('/plans');
await tileDone('课程A');
await go('/today');
const aRows = await page.evaluate(() =>
  [...document.querySelectorAll('.item-row .item-title')].map((e) => e.textContent.replace(/\s+/g, ' '))
);
check(
  '分组完成后，孙级集合下的目标同样不提醒',
  aRows.length === 1 && aRows[0].includes('纯任务目标'),
  aRows.join(' / ')
);

// 恢复，进入混合模式验证
await page.evaluate(() => {
  [...document.querySelectorAll('.done-chip')].find((b) => b.textContent.includes('课程A'))?.click();
});
await sleep(600);

// ---------------- 四、混合模式 ----------------
const b2Row = await rowOf('混合目标一');
check('时长达标但任务缺 1 项时不显示达标', !b2Row.done && !b2Row.checkOn, b2Row.text.slice(0, 70));

await openSheetByRow('混合目标一');
let sm = await sheet();
check('混合模式详情没有「标记完成」按钮', !sm.buttons.some((b) => b.includes('标记完成')), sm.buttons.join('|'));
check('详情说明还差任务', sm.text.includes('未达标') && sm.text.includes('任务 1 项'), sm.text.slice(-60));
check('详情依然显示时长与任务两条进度', sm.text.includes('累计专注') && sm.text.includes('任务清单'));

await closeSheet();
await clickRowCheck('混合目标一');
const toast1 = await toastText();
d = await storeNow();
check('混合模式强行手动完成被拦下并提示', toast1.includes('混合模式'), toast1);
check(
  '拦下后没有写入 manual 记录',
  d.records.filter((r) => r.itemId === 'b2' && r.kind === 'manual').length === 0
);

await openSheetByRow('混合目标一');
await page.evaluate(() => {
  [...document.querySelectorAll('.modal .task-item')].find((e) => e.textContent.includes('任务二'))?.click();
});
await sleep(600);
d = await storeNow();
sm = await sheet();
check(
  '时长达标且任务全勾后才派生完成',
  d.records.some((r) => r.itemId === 'b2' && r.kind === 'done' && r.periodKey === TODAY),
  `done=${d.records.filter((r) => r.itemId === 'b2' && r.kind === 'done').length}`
);
check('达标后详情显示已达标', sm.text.includes('已达标'), sm.text.slice(-50));
await closeSheet();

const b3Row = await rowOf('混合目标二');
check('任务全勾但时长未达同样不算达标', !b3Row.done && !b3Row.checkOn, b3Row.text.slice(0, 70));
await openSheetByRow('混合目标二');
const s3 = await sheet();
check('未达原因指出还差专注时长', s3.text.includes('还需') && s3.text.includes('专注'), s3.text.slice(-50));
await closeSheet();

// ---------------- 五、计时面板 ----------------
await openSheetByRow('番茄目标');
await page.evaluate(() => {
  [...document.querySelectorAll('.modal button')].find((b) => b.textContent.includes('开始番茄'))?.click();
});
await sleep(900);
const st = await sheet();
check('详情里出现大号计时器', !!st.clock && /^\d+:\d{2}$/.test(st.clock), String(st.clock));
check('计时器字号明显放大（>=40px）', st.clockSize >= 40, `${st.clockSize}px`);
check('计时面板只有一个暂停按钮', st.buttons.filter((b) => b === '暂停').length === 1, st.buttons.join('|'));
await page.screenshot({ path: path.join(ROOT, '.shots', 'v3-timer.png') });
await page.evaluate(() => {
  [...document.querySelectorAll('.modal button')].find((b) => b.textContent.includes('结束计时'))?.click();
});
await sleep(500);

// ---------------- 六、复制不继承完成态 ----------------
await go('/plans');
await tileDone('独立C');
await sleep(400);
await page.evaluate(() => {
  const t = [...document.querySelectorAll('.tile')].find((e) => e.querySelector('.tile-name')?.textContent?.trim() === '独立C');
  t?.querySelector('.tile-more')?.click();
});
await sleep(300);
await page.evaluate(() => {
  [...document.querySelectorAll('.menu button')].find((b) => b.textContent.includes('复制'))?.click();
});
await sleep(600);
d = await storeNow();
const copy = d.nodes.find((n) => n.name.includes('独立C 副本'));
check('复制出的集合不继承完成状态', !!copy && !copy.doneAt, String(copy?.doneAt));

// ---------------- 七、集合详情内的完成入口 ----------------
await openTile('独立C');
const cToolbar = await page.evaluate(() =>
  [...document.querySelectorAll('.toolbar button')].map((b) => b.textContent.trim())
);
check('集合详情页有恢复提醒入口', cToolbar.some((t) => t.includes('恢复提醒')), cToolbar.join('|'));

await page.evaluate(() => {
  [...document.querySelectorAll('.toolbar button')].find((b) => b.textContent.includes('恢复提醒'))?.click();
});
await sleep(500);
d = await storeNow();
check('集合详情里可以恢复提醒', !d.nodes.find((n) => n.id === 'C').doneAt);

await page.evaluate(() => {
  [...document.querySelectorAll('.toolbar button')].find((b) => b.textContent.includes('标记完成'))?.click();
});
await sleep(500);
d = await storeNow();
check('集合详情里可以标记完成', typeof d.nodes.find((n) => n.id === 'C').doneAt === 'number');

await page.evaluate(() => {
  const row = [...document.querySelectorAll('.item-row')].find((e) => e.textContent.includes('纯任务目标'));
  row?.querySelector('.item-main')?.click();
});
await sleep(450);
const sDone = await sheet();
check('目标详情标明所属集合已完成', sDone.text.includes('所属集合已完成'), sDone.text.slice(0, 60));
await closeSheet();

// ---------------- 八、混合模式必须至少一条任务 ----------------
await page.evaluate(() => {
  [...document.querySelectorAll('.toolbar button')].find((b) => b.textContent.includes('新建目标'))?.click();
});
await sleep(500);
await page.evaluate(() => {
  const input = document.querySelector('.modal input.input');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, '没有任务的混合目标');
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
await sleep(150);
await page.evaluate(() => {
  [...document.querySelectorAll('.modal .opt')].find((b) => b.textContent.includes('混合'))?.click();
});
await sleep(250);
const mixHint = await page.evaluate(() => document.querySelector('.modal')?.textContent?.includes('至少留一条任务'));
check('混合模式在编辑器里给出任务要求提示', !!mixHint);
await page.evaluate(() => {
  [...document.querySelectorAll('.modal-foot button')].find((b) => b.textContent.trim() === '保存')?.click();
});
await sleep(500);
const mixToast = await toastText();
d = await storeNow();
check(
  '混合模式没有任务时创建被拦截',
  mixToast.includes('至少') && !d.items.some((i) => i.title === '没有任务的混合目标'),
  mixToast
);
check('拦截后弹窗保留，方便补任务', !!(await page.$('.modal')));
await page.evaluate(() => document.querySelector('.modal-head button')?.click());
await sleep(300);

// ---------------- 九、历史脏数据：混合模式的手动完成要被清掉 ----------------
const dirty = {
  version: 2,
  nodes: [{ id: 'S', parentId: null, name: '历史集合', color: '#4a6fa5', icon: '📘', createdAt: NOW, childKind: 'item', doneAt: null }],
  items: [
    {
      id: 'm1', setId: 'S', title: '旧混合目标', content: '', scope: 'daily', dueDate: null,
      mode: 'mixed', targetMinutes: 5, pomoMinutes: 0,
      tasks: [{ id: 'x1', title: '甲' }, { id: 'x2', title: '乙' }], order: 0, createdAt: NOW
    }
  ],
  records: [
    { id: 'd1', ts: NOW, date: TODAY, periodKey: TODAY, setId: 'S', itemId: 'm1', kind: 'manual' },
    { id: 'd2', ts: NOW, date: TODAY, periodKey: TODAY, setId: 'S', itemId: 'm1', kind: 'done' }
  ],
  settings: seed.settings,
  timer: null
};
await writeData(dirty);
await reload('/today');
d = await storeNow();
check(
  '旧的手动完成记录不再让混合目标达标',
  !d.records.some((r) => r.itemId === 'm1' && r.kind === 'done'),
  `done=${d.records.filter((r) => r.itemId === 'm1' && r.kind === 'done').length}`
);
const dirtyRow = await rowOf('旧混合目标');
check('历史混合目标显示为未达标', !!dirtyRow && !dirtyRow.done && !dirtyRow.checkOn);

check('无控制台异常', errs.length === 0, errs.join(' | '));
await page.screenshot({ path: path.join(ROOT, '.shots', 'v3-plans.png') });
await browser.close();
const failed = results.filter((x) => !x).length;
console.log(`\n结果：${results.length - failed} 通过 / ${failed} 失败`);
process.exit(failed ? 1 : 0);
