import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PluginTranslationRuntime } from '@getpaseo/plugin/client/host';

test('Paseo resolves watcher entry and panel labels in Traditional Chinese and falls back to English', async () => {
  // Static Chinese labels break English hosts, while static English labels ignore Traditional Chinese hosts.
  const { messages } = await import('../client/messages.ts');
  for (const locale of ['zh-Hant', 'zh-TW', 'en', 'zh-CN', undefined]) {
    const runtime = new PluginTranslationRuntime({
      // @ts-expect-error Exercise the runtime when the host supplies no locale.
      getLocale: () => locale,
      subscribe: () => () => {},
    });
    try {
      const labels = [
        runtime.t(messages, 'open'),
        runtime.t(messages, 'title'),
      ];
      assert.deepEqual(labels, locale === 'zh-Hant' || locale === 'zh-TW'
        ? ['在右側開啟 Bridge 停住的卡片面板', '值班']
        : ['Open the Bridge stopped-cards panel on the right', 'Watcher']);
      // A stale health label or missing locale must not leak into the panel.
      const keys = ['overview', 'schedules', 'councilTitle',
        'healthRecent', 'healthOverdue', 'healthDegraded', 'healthMissing', 'healthUnreadable', 'healthLoading'] as const;
      assert.deepEqual(keys.map(key => runtime.t(messages, key)), locale === 'zh-Hant' || locale === 'zh-TW'
        ? ['停住的卡片', '排程', '議會',
          '巡檢狀態｜近期已完成', '巡檢狀態｜已逾時', '巡檢狀態｜完成但有異常', '巡檢狀態｜找不到 heartbeat.json', '巡檢狀態｜無法讀取 heartbeat.json', '正在讀取巡檢狀態…']
        : ['Stopped cards', 'Schedules', 'Council',
          'Watcher checks | Recent', 'Watcher checks | Overdue', 'Watcher checks | Completed with an issue', 'Watcher checks | heartbeat.json missing', 'Watcher checks | heartbeat.json unreadable', 'Loading watcher checks…']);
      const refreshedNow = runtime.t(messages, 'refreshedNow');
      const refreshedAgo = runtime.t(messages, 'refreshedAgo', {
        time: runtime.t(messages, 'compactMinutes', { count: 2 }),
      });
      assert.deepEqual([refreshedNow, refreshedAgo], locale === 'zh-Hant' || locale === 'zh-TW'
        ? ['剛剛更新', '2 分前更新']
        : ['Refreshed just now', 'Refreshed 2m ago']);
    } finally {
      runtime.dispose();
    }
  }
});

test('ledger no-seat line is translated for Traditional Chinese and differs from English', async () => {
  const { messages } = await import('../client/messages.ts');
  const line = (locale: string) => {
    const runtime = new PluginTranslationRuntime({
      getLocale: () => locale,
      subscribe: () => () => {},
    });
    try {
      return runtime.t(messages, 'ledgerNoSeat', { count: 1, total: 2 });
    } finally {
      runtime.dispose();
    }
  };
  assert.equal(line('zh-Hant'), '沒有負責人：1／2');
  assert.equal(line('en'), 'no seat: 1 of 2');
  assert.notEqual(line('zh-Hant'), line('en'));
});

test('health states keep the strict eight-minute boundary and degrade without inventing success', async () => {
  const { healthStatus } = await import('../client/time.ts');
  const now = Date.parse('2026-12-03T00:00:00Z');
  const input = { state: 'complete' as const, finished: '2026-12-02T23:52:00Z', result: 'ok' };
  assert.equal(healthStatus(input, now), 'recent');
  assert.equal(healthStatus(input, now + 1), 'overdue');
  assert.equal(healthStatus({ ...input, result: 'error' }, now), 'degraded');
  assert.equal(healthStatus({ ...input, finished: '2026-12-03T00:00:01Z' }, now), 'unreadable');
  assert.equal(healthStatus({ state: 'missing' }, now), 'missing');
  assert.equal(healthStatus({ state: 'unreadable' }, now), 'unreadable');
});
