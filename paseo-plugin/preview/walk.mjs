import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createPaseoClient } from '@getpaseo/client';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';

const { values } = parseArgs({
  options: {
    'service-journal': { type: 'boolean' }, 'watcher-facts': { type: 'boolean' }, 'watcher-four-views': { type: 'boolean' },
    ac: { type: 'string' }, regression: { type: 'boolean' },
    'base-url': { type: 'string' }, screenshots: { type: 'string' },
  },
});
const ac = values.ac;
const url = new URL(values['base-url']);
assert(Number(Boolean(values['service-journal'])) + Number(Boolean(values.regression)) + Number(Boolean(values['watcher-facts'])) + Number(Boolean(values['watcher-four-views'])) + Number(Boolean(ac && !values['watcher-facts'] && !values['watcher-four-views'])) === 1
  && (!ac || (values['watcher-four-views'] ? /^[123]$/ : values['watcher-facts'] ? /^[234]$/ : /^[1-8]$/).test(ac))
  && (!(values['watcher-facts'] || values['watcher-four-views']) || ac), 'Choose a suite and its acceptance criterion');
assert.equal(url.origin, `http://127.0.0.1:${url.port}`);
assert.equal(url.href, url.origin + '/');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const revision = git('rev-parse', 'HEAD');
const runtime = readdirSync('dist')
  .filter((name) => /^preview\.[A-Za-z0-9]+$/.test(name))
  .map((name) => join('dist', name))
  .find((directory) => {
    try {
      const run = JSON.parse(readFileSync(join(directory, 'run.json'), 'utf8'));
      if (run.url !== url.origin || !/^[0-9a-f]{40}$/.test(run.revision)) return false;
      git('diff', '--quiet', run.revision, revision, '--', '.', ':(exclude)preview/walk.mjs');
      process.kill(run.pid, 0);
      return true;
    } catch {
      return false;
    }
  });
assert(runtime, 'Start the committed candidate with npm run preview');
const suiteName = values['service-journal'] ? 'Service journal' : values.regression ? 'Regression' : 'Original panel AC-' + ac;
console.log(`${suiteName} served candidate ${revision} at ${url.origin}`);

const tool = process.env.PREVIEW_BROWSER_BIN ?? 'agent-browser';
const chrome = process.env.PREVIEW_CHROME_BIN;
assert(chrome, 'Set PREVIEW_CHROME_BIN to a Chromium executable');
const browserArgs = ['--json', '--session', `watcher-preview-${process.pid}`, '--executable-path', chrome, '--allowed-domains', '127.0.0.1'];
const browserEnv = { ...process.env };
delete browserEnv.AGENT_BROWSER_RESTORE;
delete browserEnv.AGENT_BROWSER_STATE;
delete browserEnv.AGENT_BROWSER_SESSION_NAME;

function browser(...args) {
  const output = execFileSync(tool, [...browserArgs, ...args], { env: browserEnv, encoding: 'utf8', timeout: 15000 });
  const response = JSON.parse(output);
  assert(response.success, response.error);
  return response.data;
}
const testId = (name) => `[data-testid="${name}"]`;
const panel = testId('watcher-panel');
const rowSelector = '[data-testid^="watcher-row-"]';
const roleClick = (role, label) => browser('find', 'role', role, 'click', '--name', label, '--exact');
const click = (name) => browser('click', testId(name));
const wait = (name) => browser('wait', testId(name), '--timeout', '8000');
const evaluate = (script) => browser('eval', script).result;
const snapshot = () => browser('snapshot', '-i').snapshot;

function refFor(pattern, tree = snapshot()) {
  const line = tree.split('\n').find((entry) => pattern.test(entry));
  return line?.match(/\[ref=(\w+)/)?.[1];
}
function clickRef(pattern, tree = snapshot()) {
  const ref = refFor(pattern, tree);
  assert(ref, `Missing control ${pattern}`);
  browser('click', '@' + ref);
}
function labels() {
  return evaluate(`[...document.querySelectorAll('${rowSelector}')].map(row => row.getAttribute('aria-label'))`);
}
function groupLabels() {
  return evaluate(`[...document.querySelectorAll('${testId('watcher-group-name')}')].map(group => group.innerText)`);
}
function filter(id, name) {
  click('watcher-' + id);
  roleClick('option', name);
}
function shoot(name, selector = panel) {
  if (!values.screenshots) return;
  mkdirSync(values.screenshots, { recursive: true });
  browser('screenshot', selector, join(values.screenshots, name + '.png'));
}
function openPanel() {
  const visible = `!!document.querySelector('${testId('watcher-list')}')?.clientWidth`;
  const controls = 'Open watcher activity on the right|在右側開啟看守活動|(?:Open|Close) Explorer sidebar|(?:打开|关闭).*资源管理器';
  browser('wait', '--fn', `${visible} || [...document.querySelectorAll('[aria-label]')].some(element =>
    element.clientWidth && /^[ ]*(${controls})$/i.test(element.getAttribute('aria-label')))`, '--timeout', '7000');
  if (evaluate(visible)) return;
  const tree = snapshot();
  const direct = /button "(Open watcher activity on the right|在右側開啟看守活動)"/i;
  const explorer = /button "(Open Explorer sidebar|打开[^"]*资源管理器[^"]*)"/i;
  if (refFor(direct, tree)) clickRef(direct, tree);
  else if (refFor(explorer, tree)) clickRef(explorer, tree);
  if (!evaluate(visible)) clickRef(/button "(Watcher|值班|Watcher activity|看守活動)"/);
  wait('watcher-list');
}
function selectLanguage(language) {
  browser('open', new URL('/settings/general', url).href);
  const languages = 'System|系统|系統|English|简体中文|繁體中文';
  browser('wait', '--fn', `[...document.querySelectorAll('[aria-expanded=false]')].some(element =>
    element.clientWidth && /^(${languages})$/.test(element.textContent.trim()))`, '--timeout', '8000');
  clickRef(new RegExp(`button "(${languages})" \\[expanded=false`));
  const tree = snapshot();
  const options = {
    en: /menuitem "English(?: - [^"]*)?"/,
    'zh-CN': /menuitem "简体中文(?: - [^"]*)?"/,
    'zh-Hant': /menuitem ".*(?:繁體中文|Traditional Chinese)/,
  };
  assert(refFor(options[language], tree), `Installed Paseo has no ${language} language option`);
  clickRef(options[language], tree);
  return tree;
}
async function connect() {
  browser('open', url.href);
  let direct;
  for (let attempt = 0; attempt < 24; attempt++) {
    const tree = snapshot();
    direct = refFor(/"(直接連接|直接连接|Direct Connection)" \[ref=/i, tree);
    if (direct || tree.includes('Watcher preview')) break;
    await setTimeout(250);
  }
  if (direct) {
    browser('click', '@' + direct);
    const tree = snapshot();
    const host = refFor(/textbox "Host"/i, tree);
    const port = refFor(/textbox "(Port|連接埠|端口)"/i, tree);
    assert(host && port, 'Missing direct connection address fields');
    browser('fill', '@' + host, '127.0.0.1');
    browser('fill', '@' + port, url.port);
    clickRef(/button "(Connect|連線|連接|连接)"/i, tree);
  }
  browser('wait', '--text', 'Watcher preview', '--timeout', '10000');
  browser('find', 'text', 'Watcher preview', 'click', '--exact');
}
function setCompact() {
  browser('set', 'viewport', '390', '760');
  openPanel();
}
function readPanel() {
  return evaluate(`({
    offset: document.querySelector('${testId('watcher-list')}').scrollTop,
    filters: ['watcher-type','watcher-agent'].map(id => document.querySelector('[data-testid="' + id + '"]').innerText),
    search: document.querySelector('${testId('watcher-search')}').value,
    tab: document.querySelector('[data-testid=watcher-grouping] [role=tab][aria-selected=true]')?.innerText,
    groups: [...document.querySelectorAll('${testId('watcher-group')}')].map(group => group.getAttribute('aria-expanded'))
  })`);
}
function checkDetail(row, close) {
  const before = readPanel();
  click(row);
  wait('watcher-dialog');
  const geometry = evaluate(`(() => {
    const el = document.querySelector('${testId('watcher-detail-scroll')}');
    const message = document.querySelector('${testId('watcher-detail-message')}');
    const raw = document.querySelector('${testId('watcher-detail-raw')}');
    return [el.scrollHeight, el.clientHeight, message.innerText.endsWith('End of event.'), raw === null];
  })()`);
  assert(geometry[0] > geometry[1] && geometry[2] && geometry[3]);
  evaluate(`document.querySelector('${testId('watcher-detail-scroll')}').scrollTop = ${geometry[0]}`);
  assert(evaluate(`document.querySelector('${testId('watcher-detail-scroll')}').scrollTop`) > 0);
  browser('press', 'Tab');
  assert(evaluate(`document.querySelector('${testId('watcher-dialog')}').contains(document.activeElement)`));
  close();
  browser('wait', testId('watcher-dialog'), '--state', 'hidden', '--timeout', '5000');
  assert.deepEqual(readPanel(), before);
  assert.equal(evaluate('document.activeElement.getAttribute("data-testid")'), row);
  assert.equal(evaluate(`document.querySelector('${testId(row)}').getAttribute('aria-selected')`), 'true');
}

function inPage(fn, ...args) {
  return evaluate(`(${fn})(...${JSON.stringify(args)})`);
}

async function runRegression() {
  await test('Watcher activity on the running preview', async (suite) => {
    await connect();
    openPanel();
    browser('wait', rowSelector, '--timeout', '8000');
    browser('set', 'viewport', '1100', '640');

    // Hard-coded Traditional Chinese leaks through when the host is English.
    await suite.test('running English host uses English entry, tab and filter labels', () => {
      assert(refFor(/button "(Open watcher activity on the right|Watcher)"/), 'English entry label is missing');
      assert.match(evaluate(`document.querySelector('${panel}')?.innerText`) ?? '', /Watcher.*By time.*By agent/s);
      assert.deepEqual(readPanel().filters, ['Event type', 'Watched agent']);
    });

    // The old layout placed search below bare triggers and did not reserve leading icon slots.
    await suite.test('full-width search sits above two outlined filters with leading icons', () => {
      const layout = inPage((selectors) => {
        const search = document.querySelector(selectors.search);
        const field = search.parentElement;
        const searchIcon = field.querySelector(selectors.searchIcon);
        const type = document.querySelector(selectors.type);
        const agent = document.querySelector(selectors.agent);
        const rect = (node) => node.getBoundingClientRect();
        const outline = (node) => {
          const style = getComputedStyle(node);
          return parseFloat(style.borderTopWidth) > 0 && parseFloat(style.borderTopLeftRadius) >= 6;
        };
        return {
          searchAbove: rect(field).bottom <= Math.min(rect(type).top, rect(agent).top),
          searchFullWidth: Math.abs(rect(field).left - rect(type).left) < 1 &&
            rect(field).right >= rect(agent).right &&
            rect(field).width >= rect(type.parentElement.parentElement).width - 1,
          searchHasLeadingIcon: !!searchIcon && rect(searchIcon).width > 0 &&
            rect(searchIcon).right <= rect(search).left + parseFloat(getComputedStyle(search).paddingLeft),
          searchOutlined: outline(field),
          filters: [type, agent].map((trigger) => {
            const icon = trigger.querySelector('[data-testid$="-leading-icon"]');
            const label = trigger.querySelector('[data-testid$="-label"]');
            const arrow = trigger.querySelector('[data-testid$="-arrow"]');
            return {
              outlined: outline(trigger),
              leading: !!icon && !!label && rect(icon).width > 0 && rect(icon).right <= rect(label).left,
              trailing: !!label && !!arrow && rect(label).right <= rect(arrow).left,
            };
          }),
        };
      }, {
        search: testId('watcher-search'), searchIcon: testId('watcher-search-leading-icon'),
        type: testId('watcher-type'), agent: testId('watcher-agent'),
      });
      assert(layout.searchAbove, 'Search must appear above both filters');
      assert(layout.searchFullWidth && layout.searchOutlined && layout.searchHasLeadingIcon);
      assert(layout.filters.every(({ outlined, leading, trailing }) => outlined && leading && trailing));
      if (values.screenshots) {
        browser('set', 'media', 'dark');
        shoot('filter-area', testId('watcher-filter-area'));
      }
    });

    // Button menus with the same text do not offer dropdown keyboard semantics.
    await suite.test('two keyboard-operable dropdowns share one row', () => {
      const type = testId('watcher-type');
      const agent = testId('watcher-agent');
      const top = inPage((type, agent) => [type, agent].map((selector) => {
        const control = document.querySelector(selector);
        return [control.getAttribute('role'), control.getBoundingClientRect().top];
      }), type, agent);
      assert.deepEqual(top.map(([role]) => role), ['combobox', 'combobox']);
      assert(Math.abs(top[0][1] - top[1][1]) < 1);
      browser('focus', type);
      browser('press', 'Enter');
      assert(evaluate(`!!document.querySelector('[role="listbox"]')`));
      browser('press', 'Escape');
      assert.equal(evaluate(`document.querySelector('${type}').getAttribute('aria-expanded')`), 'false');
      assert.equal(evaluate('document.activeElement.dataset.testid'), 'watcher-type');
    });

    // A newer child must promote its registrar root, with each event shown only once.
    await suite.test('time and registrar tabs organize the same events', () => {
      assert(evaluate(`!!document.querySelector('${testId('watcher-by-time')}[aria-selected=true]')`),
        'By time should be the initially selected tab');
      const timeRows = labels();
      const timestamps = timeRows.map((row) => row.split(' · ').at(-1));
      assert.deepEqual(timestamps, timestamps.toSorted().reverse());
      click('watcher-by-agent');
      try {
        assert.deepEqual(groupLabels(), [
          'Harbor coordinator', 'Intake agent', 'Delivery agent', 'Lighthouse coordinator', 'Unknown registrar',
        ]);
        assert.equal(labels().length, timeRows.length);
        const ids = () => evaluate(`[...document.querySelectorAll('${rowSelector}')].map(row => row.dataset.testid)`);
        const expanded = ids();
        assert.equal(new Set(expanded).size, timeRows.length);
        browser('find', 'first', testId('watcher-group'), 'click');
        assert(ids().length < expanded.length);
        browser('find', 'first', testId('watcher-group'), 'click');
        assert.deepEqual(ids(), expanded);
      } finally {
        click('watcher-by-time');
      }
    });

    // Check actual glyph geometry: a left-aligned or top-aligned slot cannot pass.
    await suite.test('every rendered row icon is centered on both axes', () => {
      const offsets = inPage((rows, icons) => [...document.querySelectorAll(rows)].map(row => {
        const slot = row.querySelector(icons);
        if (!slot) return null;
        const box = slot.getBoundingClientRect();
        const glyphRange = document.createRange();
        glyphRange.selectNodeContents(slot.firstElementChild);
        const glyph = glyphRange.getBoundingClientRect();
        const center = (rect, start, size) => rect[start] + rect[size] / 2;
        return [
          center(glyph, 'left', 'width') - center(box, 'left', 'width'),
          center(glyph, 'top', 'height') - center(box, 'top', 'height'),
        ];
      }), rowSelector, testId('watcher-icon-slot'));
      const failed = offsets.findIndex((offset) => !offset?.every((delta) => Math.abs(delta) < 1));
      assert(offsets.length > 0 && failed === -1,
        `Expected centered glyphs, row ${failed} had offset ${JSON.stringify(offsets[failed])}`);
    });

    // A sibling arrow must keep its direction and centerline independent of label width.
    await suite.test('dropdown arrows align with labels and point down when closed', () => {
      for (const name of ['type', 'agent']) {
        const geometry = () => inPage((trigger, arrow) => {
          const control = document.querySelector(trigger);
          const slot = document.querySelector(arrow);
          if (!slot) return null;
          const text = control.querySelector('[data-testid$="-label"]');
          if (!text) return null;
          const label = text.getBoundingClientRect();
          const icon = slot.getBoundingClientRect();
          const rotation = new DOMMatrixReadOnly(getComputedStyle(slot.firstElementChild).transform);
          return {
            right: icon.left >= label.right,
            offset: icon.top + icon.height / 2 - label.top - label.height / 2,
            lines: getComputedStyle(text).whiteSpace,
            opensDown: rotation.b > 0,
          };
        }, testId('watcher-' + name), testId('watcher-' + name + '-arrow'));
        const closed = geometry();
        assert(closed?.right && Math.abs(closed.offset) < 1 && closed.opensDown,
          `Unaligned or incorrectly oriented ${name} arrow: ${JSON.stringify(closed)}`);
        assert.equal(closed.lines, 'nowrap');
        click('watcher-' + name);
        try {
          assert.equal(geometry().opensDown, false);
        } finally {
          browser('press', 'Escape');
        }
      }
    });

    function openContext(index) {
      const row = inPage((selector, index) => [...document.querySelectorAll(selector)]
        .filter((row) => row.innerText.includes('△'))[index]?.dataset.testid, rowSelector, index);
      assert(row, 'The synthetic preview must contain a context warning');
      browser('scrollintoview', testId(row));
      click(row);
      wait('watcher-dialog');
      return row;
    }

    function closeDetail() {
      clickRef(/button "(Close activity details|關閉活動詳細資料|關閉)"/);
      browser('wait', '--fn', `!document.querySelector('${testId('watcher-dialog')}')`, '--timeout', '5000');
    }

    const logPath = join(runtime, 'fixtures', 'alerts.log');

    // A prose dump cannot replace labeled fields, and showing formatted text as Raw loses the record.
    await suite.test('structured log keeps exact raw record behind a disclosure', () => {
      openContext(0);
      try {
        const fields = evaluate(`document.querySelector('${testId('watcher-detail-fields')}')?.innerText`);
        assert.match(fields ?? '', /Source\s+Watcher log\s+Registrar\s+.*\s+Watched agent\s+.*\s+Recipient\s+.*/);
        const raw = testId('watcher-detail-raw');
        assert.equal(evaluate(`document.querySelector('${raw}') === null`), true);
        click('watcher-detail-raw-toggle');
        const line = evaluate(`document.querySelector('${raw}').textContent`);
        assert.match(line, /^\S+ ALERT watch=w-[a-f0-9]+ cond=context -> /);
        assert(readFileSync(logPath, 'utf8').split('\n').includes(line));
      } finally {
        closeDetail();
      }
    });

    // Both source shapes must display breaks without editing the original log.
    await suite.test('one-line sentences and existing message breaks render on distinct lines', () => {
      for (const [index, shape] of [[0, 'explicit breaks'], [1, 'one-line sentences']]) {
        openContext(index);
        try {
          const display = inPage((selector) => {
            const node = document.querySelector(selector);
            if (!node) return null;
            const range = document.createRange();
            const lineTop = (term) => {
              const offset = node.firstChild.textContent.indexOf(term);
              if (offset < 0) return null;
              range.setStart(node.firstChild, offset);
              range.setEnd(node.firstChild, offset + term.length);
              return range.getBoundingClientRect().top;
            };
            return {
              lines: node.textContent.split('\n'),
              first: lineTop('Record 1 ·'),
              second: lineTop('Record 2 ·'),
              font: getComputedStyle(node).fontFamily,
              selectable: getComputedStyle(node).userSelect,
            };
          }, testId('watcher-detail-message'));
          assert(display, `No readable message block for ${shape}`);
          assert.match(display.lines[0], /^Record 1 ·/);
          assert.match(display.lines[1], /^Record 2 ·/);
          assert.equal(display.lines.at(-1), 'End of event.');
          assert(display.first !== null && display.second > display.first);
          assert.match(display.font, /monospace/i);
          assert.notEqual(display.selectable, 'none');
        } finally {
          closeDetail();
        }
      }
    });

    // A case-insensitive match must still intersect both dropdowns, including after a view switch.
    await suite.test('search intersects both dropdowns and persists across tabs and detail', () => {
      const search = testId('watcher-search');
      assert(evaluate(`!!document.querySelector('${search}')`), 'Keyword search control is missing');
      filter('type', 'Context warning');
      filter('agent', 'West agent');
      try {
        browser('fill', search, 'HARBOR');
        assert.equal(labels().length, 1);
        assert.match(labels()[0], /^Context warning · Harbor coordinator → West agent/);
        click('watcher-by-agent');
        assert.equal(labels().length, 1);
        const before = readPanel();
        openContext(0);
        closeDetail();
        assert.deepEqual(readPanel(), before);
        browser('fill', search, 'no synthetic match');
        assert.deepEqual(labels(), []);
      } finally {
        browser('fill', search, ' ');
        browser('press', 'Backspace');
        click('watcher-by-time');
        filter('type', 'All');
        filter('agent', 'All');
      }
    });

    // Ensure the selected row and a nonzero scroll offset survive both actual successful reads.
    await suite.test('manual refresh and ten-second polling preserve filtered list state', () => {
      const refreshed = testId('watcher-refreshed-at');
      const readTime = () => evaluate(`document.querySelector('${refreshed}')?.textContent`);
      assert.match(readTime() ?? '', /^Refreshed (?:just now|.+ ago)$/);
      const original = readFileSync(logPath, 'utf8');
      const context = original.split('\n').find((line) => /cond=context.*Record 1/.test(line) && /T07:14:00Z/.test(line));
      assert(context, 'West agent context fixture missing');
      const update = (text) => {
        const temporary = logPath + '.regression';
        writeFileSync(temporary, text);
        renameSync(temporary, logPath);
      };
      const refresh = (expectedRows, isManual) => {
        const start = Date.now();
        if (isManual) click('watcher-refresh');
        try {
          browser('wait', '--fn', `document.querySelectorAll('${rowSelector}').length === ${expectedRows}`,
            '--timeout', isManual ? '4000' : '12500');
        } catch {
          assert.equal(labels().length, expectedRows, `Expected refreshed rows with panel state ${JSON.stringify(readPanel())}`);
        }
        return Date.now() - start;
      };
      try {
        const extra = Array.from({ length: 18 }, (_, index) =>
          context.replace(/^\S+/, `2000-12-02T06:${String(index).padStart(2, '0')}:00Z`));
        update(original + extra.join('\n') + '\n');
        refresh(30, true);
        filter('type', 'Context warning');
        filter('agent', 'West agent');
        browser('fill', testId('watcher-search'), 'HARBOR');
        assert.equal(labels().length, 19);
        const row = openContext(9);
        closeDetail();
        const before = readPanel();
        assert(before.offset > 0, 'The filtered list must have a nonzero scroll offset');
        const selected = () => evaluate(`document.querySelector('${testId(row)}').getAttribute('aria-selected')`);
        assert.equal(selected(), 'true');

        // The update adds one older matching row, so changing a timestamp alone cannot fake a read.
        update(original + [...extra, extra[0].replace('T06:00:', 'T05:00:')].join('\n') + '\n');
        refresh(20, true);
        assert.deepEqual(readPanel(), before);
        assert.equal(selected(), 'true');

        update(original + [...extra, extra[0].replace('T06:00:', 'T05:00:'),
          extra[0].replace('T06:00:', 'T04:00:')].join('\n') + '\n');
        const elapsed = refresh(21, false);
        assert(elapsed >= 7500 && elapsed <= 12000, `Auto refresh took ${elapsed} ms`);
        assert.deepEqual(readPanel(), before);
        assert.equal(selected(), 'true');
      } finally {
        update(original);
      }
    });

  });
}

try {
  if (values['watcher-four-views']) {
    await runFourViews();
  } else if (values['watcher-facts']) {
    await runWatcherFacts();
  } else if (values['service-journal']) {
    await runServiceJournal();
  } else if (values.regression) {
    await runRegression();
  } else {
    await runAcceptanceWalk();
  }
} finally {
  browser('close');
}

async function runServiceJournal() {
  const folder = join(runtime, 'fixtures');
  const watchFiles = readdirSync(join(folder, 'watches')).sort().map(name => join('watches', name));
  const files = ['alerts.log', 'service-notices.jsonl', ...watchFiles];
  const hashes = () => files.map(name => createHash('sha256').update(readFileSync(join(folder, name))).digest('hex'));
  const before = hashes();
  const watch = JSON.parse(readFileSync(join(folder, 'watches', 'w-000001.json'), 'utf8'));
  const notices = readFileSync(join(folder, 'service-notices.jsonl'), 'utf8').trimEnd().split('\n').map(JSON.parse);
  assert.equal(watchFiles.length, 250);
  assert.equal(notices.length, 133);

  await connect();
  setCompact();
  const capture = () => inPage(selector => [...document.querySelectorAll(selector)].map(row => ({
    id: row.dataset.testid, label: row.getAttribute('aria-label'), text: row.innerText,
    active: !!row.querySelector('[data-testid="watcher-in-progress"]'),
  })), rowSelector);
  const close = () => {
    browser('press', 'Escape');
    browser('wait', testId('watcher-dialog'), '--state', 'hidden', '--timeout', '5000');
  };
  const inspect = (id) => {
    browser('scrollintoview', testId(id));
    click(id);
    wait('watcher-dialog');
    return evaluate(`document.querySelector('${testId('watcher-dialog')}').innerText`);
  };

  browser('wait', rowSelector, '--timeout', '8000');
  const timeRows = capture();
  const identities = timeRows.map(row => row.id).sort();
  assert.equal(identities.length, 464);
  assert.equal(new Set(identities).size, 464);
  const times = timeRows.map(row => Date.parse(row.label.match(/\d{4}-\d\d-\d\dT[^ ]+/)?.[0]));
  assert.ok(times.every((time, index) => Number.isFinite(time) && (!index || time <= times[index - 1])));
  assert.ok(notices.every(row => identities.includes('watcher-row-journal-' + row.id)));
  assert.ok(timeRows.some(row => row.active));
  assert.ok(timeRows.filter(row => row.active).every(row => row.label.startsWith('Wait started ·')));
  const relativeTime = /^(?:now|\d+m|\d+h(?: \d+m)?|\d+d(?: \d+h)?)$/u;
  const timeLabel = testId(timeRows[0].id) + ' ' + testId('watcher-time');
  assert.match(evaluate(`document.querySelector('${timeLabel}').innerText`), relativeTime);
  browser('hover', timeLabel);
  wait('watcher-tooltip');
  assert.match(evaluate(`document.querySelector('${testId('watcher-tooltip')}').innerText`),
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC\+8$/u);
  assert.ok(inPage((selector) => [...document.querySelectorAll(selector)].every(row => {
    const icon = row.querySelector('[data-testid="watcher-icon-slot"]').getBoundingClientRect();
    const rail = row.querySelector('[data-testid="watcher-time-rail"]');
    const center = box => box.top + box.height / 2;
    const midline = center(row.getBoundingClientRect());
    return icon.width === 20 && icon.height === 20 && Math.abs(center(icon) - midline) < 1
      && [...rail.children].every(el => Math.abs(center(el.getBoundingClientRect()) - midline) < 1);
  }), rowSelector));
  const active = timeRows.find(row => row.active);
  const dot = testId(active.id) + ' ' + testId('watcher-in-progress');
  browser('scrollintoview', dot);
  browser('hover', dot);
  wait('watcher-tooltip');
  assert.equal(evaluate(`document.querySelector('${testId('watcher-tooltip')}').closest('${testId('watcher-list')}') === null`), true);
  assert.match(evaluate(`document.querySelector('${testId('watcher-tooltip')}').innerText`),
    /^Wait still in progress: .+/);
  browser('hover', testId('watcher-by-time'));
  shoot('by-time');

  click('watcher-by-agent');
  assert.deepEqual(capture().map(row => row.id).sort(), identities);
  const groups = groupLabels();
  assert.match(evaluate(`document.querySelector('${testId('watcher-latest-time')}').innerText`).replace(/^Latest /u, ''), relativeTime);
  assert.equal(groups.length, 5);
  for (const name of ['Harbor coordinator', 'Intake coordinator', 'Demo agent 2', 'Lighthouse coordinator', 'Unknown registrar']) {
    assert.ok(groups.includes(name));
  }
  assert.equal(groups.indexOf('Intake coordinator'), groups.indexOf('Harbor coordinator') + 1);
  assert.equal(groups.indexOf('Demo agent 2'), groups.indexOf('Intake coordinator') + 1);
  assert.deepEqual(inPage(() => {
    const groupSelector = '[data-testid="watcher-agent-group"]';
    const nameSelector = '[data-testid="watcher-group-name"]';
    const name = [...document.querySelectorAll(nameSelector)].find(el => el.textContent === 'Demo agent 2');
    const ancestors = [];
    for (let group = name?.closest(groupSelector); group; group = group.parentElement.closest(groupSelector)) {
      ancestors.unshift(group.querySelector(nameSelector).textContent);
    }
    return ancestors;
  }), ['Harbor coordinator', 'Intake coordinator', 'Demo agent 2']);
  const noticeGroups = inPage(selector => [...document.querySelectorAll(selector)].map(row => {
    const group = row.closest('[data-testid="watcher-agent-group"]');
    return [row.dataset.testid, group.querySelector('[data-testid="watcher-group-name"]').textContent, row.innerText];
  }), '[data-testid^="watcher-row-journal-"]');
  assert.equal(noticeGroups.length, 133);
  for (const [id, name, content] of noticeGroups) {
    const notice = notices.find(item => id === 'watcher-row-journal-' + item.id);
    assert.equal(name, notice.recipient === 'demo-lamp' ? 'Lighthouse coordinator' : 'Intake coordinator');
    assert.match(content, /Received service notice/);
  }
  browser('find', 'first', testId('watcher-group'), 'click');
  assert.ok(capture().length < 464);
  browser('find', 'first', testId('watcher-group'), 'click');
  assert.deepEqual(capture().map(row => row.id).sort(), identities);
  shoot('by-agent');
  click('watcher-by-time');

  const match = timeRows.find(row => row.label.startsWith('Context warning · Harbor coordinator → Demo agent 1'));
  assert.ok(match);
  const details = inspect(match.id);
  assert.match(evaluate(`document.querySelector('${testId('watcher-detail-time')}').innerText`), relativeTime);
  for (const field of ['registrar', 'subject', 'recipient']) {
    wait('watcher-open-agent-' + field);
    assert.ok(inPage(selector => {
      const action = document.querySelector(selector).parentElement;
      return action.nextElementSibling?.getBoundingClientRect().left >= action.getBoundingClientRect().right;
    }, testId('watcher-open-agent-' + field)));
  }
  for (const value of [watch.target, watch.host, 'Current watch', 'Current wait', '68%', 'Looks', '上下文使用量曾達 81%']) {
    assert.ok(details.includes(value), `Missing detail field: ${value}`);
  }
  assert.match(details, /Looks\s+0/);
  shoot('watch-detail', testId('watcher-dialog'));
  close();
  assert.equal(evaluate('document.activeElement.dataset.testid'), match.id);

  const journalId = 'watcher-row-journal-' + notices[0].id;
  const journal = inspect(journalId);
  assert.match(journal, /Service journal/);
  assert.match(journal, /Unknown target/);
  assert.ok(journal.includes(notices[0].message));
  assert.doesNotMatch(journal, /Current watch|Notified at|Acknowledged at/);
  assert.doesNotMatch(journal, /Host not connected/);
  const recipientAction = testId('watcher-open-agent-recipient');
  assert.equal(evaluate(`document.querySelector('${recipientAction}').getAttribute('aria-disabled')`), 'true');
  browser('hover', recipientAction);
  wait('watcher-tooltip');
  assert.equal(evaluate(`document.querySelector('${testId('watcher-tooltip')}').closest('${testId('watcher-detail-scroll')}') === null`), true);
  assert.match(evaluate(`document.querySelector('${testId('watcher-tooltip')}').innerText`),
    /Host not connected: demo-desk\.invalid/);
  shoot('journal-detail', testId('watcher-dialog'));
  close();

  const unknown = timeRows.find(row => row.label.includes('Demo agent 3'));
  assert.ok(unknown);
  inspect(unknown.id);
  browser('hover', testId('watcher-open-agent-subject'));
  browser('wait', '--text', 'Agent not found', '--timeout', '8000');
  close();

  filter('type', 'Idle');
  filter('agent', 'Unknown target');
  browser('fill', testId('watcher-search'), notices[0].message);
  const filtered = capture().map(row => row.id).sort();
  assert.ok(filtered.length > 0 && filtered.every(id => id.startsWith('watcher-row-journal-')));
  click('watcher-by-agent');
  assert.deepEqual(capture().map(row => row.id).sort(), filtered);
  click('watcher-refresh');
  assert.deepEqual(hashes(), before);

  if (watch.host === 'local') {
    const assertJump = (selector, id) => {
      browser('wait', '--fn', `[...document.querySelectorAll(${JSON.stringify(selector)})].some(el =>
        el.getAttribute('aria-label')?.includes(${JSON.stringify(id + '@local')}) &&
        el.getAttribute('aria-disabled') !== 'true')`, '--timeout', '8000');
      browser('click', selector + '[aria-label=' + JSON.stringify('Open agent · ' + id + '@local') + ']');
      browser('wait', '--fn', `decodeURIComponent(location.href).includes(${JSON.stringify(id)})`, '--timeout', '8000');
    };
    browser('fill', testId('watcher-search'), '');
    filter('type', 'All');
    filter('agent', 'All');
    click('watcher-by-time');
    inspect(match.id);
    assertJump(testId('watcher-open-agent-subject'), watch.target);
    await connect();
    openPanel();
    click('watcher-by-agent');
    if (process.env.PREVIEW_EXPECT_CLOSED_REGISTRAR === '1') {
      const action = testId('watcher-open-agent') + '[aria-label=' + JSON.stringify('Open agent · ' + watch.alert_to + '@local') + ']';
      browser('wait', '--fn', `!!document.querySelector(${JSON.stringify(action)})?.querySelector('[data-testid="watcher-agent-restart"]')`,
        '--timeout', '8000');
      assert.notEqual(evaluate(`document.querySelector(${JSON.stringify(action)}).getAttribute('aria-disabled')`), 'true');
      browser('hover', action);
      browser('wait', '--text', 'Opening would restart this agent', '--timeout', '8000');
    } else if (process.env.PREVIEW_EXPECT_ARCHIVED_REGISTRAR === '1') {
      const host = createPaseoClient({ url: `ws://${url.host}/ws`, connectTimeoutMs: 5000 });
      try {
        await host.connect();
        const registrar = host.agents.ref(watch.alert_to);
        const beforeOpen = (await registrar.refresh())?.agent;
        assert.ok(beforeOpen?.archivedAt, 'Seed an archived registrar on the isolated host');
        wait('watcher-agent-archived');
        assertJump(testId('watcher-open-agent'), watch.alert_to);
        await setTimeout(500);
        const afterOpen = (await registrar.refresh())?.agent;
        assert.deepEqual([afterOpen?.status, afterOpen?.archivedAt], [beforeOpen.status, beforeOpen.archivedAt]);
      } finally {
        await host.close();
      }
    } else {
      assertJump(testId('watcher-open-agent'), watch.alert_to);
    }
    assert.deepEqual(hashes(), before);
  } else {
    console.log('Open agent enabled and closed states require isolated agents via PREVIEW_AGENT_IDS');
  }
  console.log('Journal and legacy histories, both views, watch detail, filters, and fixture checksums checked');
}

async function runAcceptanceWalk() {
  await connect();
  openPanel();
  browser('wait', rowSelector, '--timeout', '8000');
  if (ac === '1') {
    const ordered = labels().map((row) => row.split(' · ').at(-1));
    assert.deepEqual(ordered, ordered.toSorted().reverse());
    for (const [width, height] of [[1440, 900], [390, 760]]) {
      browser('set', 'viewport', String(width), String(height));
      openPanel();
      for (const theme of ['light', 'dark']) {
        browser('set', 'media', theme);
        for (const [label, icon] of [['Idle', '◷'], ['Wait started', '▷'], ['Wait ended', '✓'], ['Expired', '⌛︎'], ['Context warning', '△']]) {
          assert(evaluate(`[...document.querySelectorAll('${rowSelector}')].some(row =>
            row.clientWidth && row.getAttribute('aria-label').startsWith('${label} · ') &&
            row.innerText.includes('${icon}') && /\\d+d/.test(row.innerText) && row.innerText.includes('›'))`));
        }
        console.log(`Checked five icon/label pairs and the time rail at ${width}×${height}, ${theme} media preference`);
      }
    }
  } else if (ac === '2') {
    filter('type', 'Context warning');
    for (const [agent, count] of [['East agent', 1], ['West agent', 2], ['Unknown target', 0]]) {
      filter('agent', agent);
      assert.equal(labels().length, count);
      assert(labels().every((row) => row.startsWith('Context warning · ') && row.includes(' → ' + agent + ' · ')));
    }
    filter('type', 'Wait ended');
    assert.match(labels()[0], /Unknown registrar → Unknown target/);
    console.log('Both filters intersect, including empty and unknown results');
  } else if (ac === '3') {
    setCompact();
    const row = 'watcher-row-2';
    evaluate(`document.querySelector('${testId('watcher-list')}').scrollTop = 10000`);
    browser('scrollintoview', testId(row));
    assert(readPanel().offset > 0);
    checkDetail(row, () => roleClick('button', 'Close activity details'));
    filter('type', 'Context warning');
    filter('agent', 'West agent');
    click('watcher-by-agent');
    checkDetail('watcher-row-4', () => browser('press', 'Escape'));
    console.log('Long raw event scrolls independently; button and Escape preserve view, filters, expansion, selection, focus and offset');
  } else if (ac === '4') {
    const config = JSON.parse(readFileSync(join(runtime, 'home', 'config.json'), 'utf8'));
    assert.equal(config.pluginsEnabled, true);
    assert.match(readFileSync(join(runtime, 'catalog.json'), 'utf8'), /watcher-activity/);
    for (const name of ['alerts.log', '.watcher-preview']) {
      const file = join(runtime, 'fixtures', name);
      renameSync(file, file + '.disabled');
      try {
        await connect();
        openPanel();
        browser('wait', '--text', 'Could not load activity.', '--timeout', '8000');
      } finally {
        renameSync(file + '.disabled', file);
      }
      roleClick('button', 'Retry');
      browser('wait', rowSelector, '--timeout', '8000');
    }
    console.log('Missing log and missing synthetic marker reject; restored files load on retry. Normal daemon comparison not run.');
  } else if (ac === '5') {
    const diff = git('diff', 'origin/main', revision, '--', '.');
    const added = diff.split('\n').filter((line) => line.startsWith('+') && !line.startsWith('+++')).join('\n');
    assert(added.length);
    assert(!/(?:(?:^|[\s"'=])(?:\/Users\/|\/home\/[^.])|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.test(added));
    console.log('Machine-path and UUID pattern scan passed. Private-value review not run.');
  } else if (ac === '6') {
    setCompact();
    browser('set', 'media', 'dark');
    shoot('by-time');
    click('watcher-by-agent');
    shoot('by-agent');
    clickRef(/button "Harbor coordinator Latest /);
    shoot('collapsed');
    clickRef(/button "Harbor coordinator Latest /);
    click('watcher-row-4');
    wait('watcher-dialog');
    shoot('detail');
    browser('press', 'Escape');

    browser('focus', testId('watcher-type'));
    browser('press', 'Enter');
    browser('wait', '[role=option]');
    browser('press', 'ArrowDown');
    browser('press', 'Enter');
    assert.match(readPanel().filters[0], /Type: Idle/);
    filter('agent', 'West agent');
    assert.equal(labels().length, 3);
    shoot('filtered');
    click('watcher-by-time');
    assert.equal(labels().length, 3);
    filter('type', 'Wait ended');
    browser('wait', '--text', 'No matching activity.');
    shoot('empty');
    console.log('Compact views, disclosure, dropdown keyboard operation, intersection and empty state checked');
  } else if (ac === '7') {
    click('watcher-by-agent');
    assert.deepEqual(groupLabels(), [
      'Harbor coordinator', 'Intake agent', 'Delivery agent', 'Lighthouse coordinator', 'Unknown registrar',
    ]);
    assert.equal(labels().length, 12);
    assert.equal(new Set(labels()).size, 12);
    filter('type', 'Idle');
    filter('agent', 'West agent');
    assert.deepEqual(groupLabels(), ['Lighthouse coordinator', 'Harbor coordinator', 'Intake agent']);
    assert.equal(labels().length, 3);
    console.log('Newer child promotes its root; filtering reorders roots and preserves a parent with no matching own events');
  } else {
    const languages = selectLanguage('en');
    await connect();
    openPanel();
    assert.match(evaluate(`document.querySelector('${panel}').innerText`), /By time\s+By agent/);
    selectLanguage('zh-CN');
    await connect();
    openPanel();
    assert.match(evaluate(`document.querySelector('${panel}').innerText`), /By time\s+By agent/);
    console.log('Host English and English fallback under Simplified Chinese passed');
    assert.match(languages, /menuitem ".*(?:繁體中文|Traditional Chinese)/, 'Installed Paseo has no Traditional Chinese language setting; real host lane unrun');
    selectLanguage('zh-Hant');
    await connect();
    openPanel();
    assert.match(evaluate(`document.querySelector('${panel}').innerText`), /依時間\s+依代理/);
    console.log('Host Traditional Chinese passed');
  }
}


async function runWatcherFacts() {
  const folder = join(runtime, 'fixtures');
  function hashes(dir = folder, prefix = '') {
    return Object.fromEntries(readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const path = join(dir, entry.name), name = join(prefix, entry.name);
      return entry.isDirectory() ? Object.entries(hashes(path, name))
        : [[name, createHash('sha256').update(readFileSync(path)).digest('hex')]];
    }).sort(([a], [b]) => a.localeCompare(b)));
  }
  const before = hashes();
  await connect();
  setCompact();
  browser('wait', rowSelector, '--timeout', '8000');
  if (ac === '2') {
    const label = evaluate(`document.querySelector('${testId('watcher-health')}').innerText`);
    assert.match(label, /heartbeat\.json/);
    assert.match(label, /Recent|Overdue|issue|missing|unreadable|近期|逾時|異常|找不到|無法讀取/i);
    assert.match(label, /gap\.json/);
    shoot('watcher-health');
  } else if (ac === '3') {
    const row = evaluate(`[...document.querySelectorAll('${rowSelector}')].find(el => /Expired|已到期/.test(el.getAttribute('aria-label') || ''))?.dataset.testid`);
    assert(row, 'Expected a synthetic stopped watch');
    click(row);
    wait('watcher-stop-reason');
    assert.match(evaluate(`document.querySelector('${testId('watcher-stop-reason')}').innerText`), /Stop reason|結束原因/);
    shoot('watcher-reason', testId('watcher-dialog'));
    browser('press', 'Escape');
    assert.equal(evaluate('document.activeElement.getAttribute("data-testid")'), row);
  } else {
    click('watcher-refresh');
    click('watcher-by-agent');
    click('watcher-by-time');
    assert.deepEqual(hashes(), before);
  }
  assert.deepEqual(hashes(), before);
  console.log('Synthetic state file map unchanged after watcher facts walk');
}


async function runFourViews() {
  const fixtureRoot = join(runtime, 'fixtures');
  const fingerprint = () => readdirSync(fixtureRoot, { recursive: true })
    .filter(name => statSync(join(fixtureRoot, name)).isFile()).sort().map(name => {
      const file = join(fixtureRoot, name);
      return [name, createHash('sha256').update(readFileSync(file)).digest('hex'), statSync(file).mtimeMs];
    });
  const before = fingerprint();
  await connect();
  openPanel();
  browser('wait', rowSelector, '--timeout', '8000');
  const noViews = () => {
    assert.equal(evaluate(`document.querySelectorAll('[data-testid^="watcher-tab-"]').length`), 0);
    assert.equal(evaluate(`document.querySelector('${testId('watcher-views')}')`), null);
    assert.equal(evaluate(`document.querySelector('${testId('watcher-purpose')}')`), null);
  };
  if (ac === '1') {
    noViews();
    for (const id of ['watcher-health', 'watcher-by-time', 'watcher-by-agent', 'watcher-search', 'watcher-type', 'watcher-agent', 'watcher-list']) wait(id);
    click('watcher-by-agent');
    wait('watcher-group');
    click('watcher-by-time');
    shoot('single-view-activity');
  }
  if (ac === '2') {
    for (const [language, title, health] of [['en', 'Watcher', 'Watcher checks'], ['zh-Hant', '值班', '巡檢狀態']]) {
      selectLanguage(language);
      await connect();
      openPanel();
      noViews();
      assert.equal(evaluate(`document.querySelector('${panel} [role=heading]').innerText`), title);
      assert.match(evaluate(`document.querySelector('${testId('watcher-health-state')}').innerText`), new RegExp(health));
    }
  }
  if (ac === '3') {
    noViews();
    await setTimeout(11000);
    assert.deepEqual(fingerprint(), before);
  }
}
