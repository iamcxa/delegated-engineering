import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const directory = process.argv[2];
if (!directory) throw new Error('Pass a new synthetic fixture directory');
await mkdir(directory);
await mkdir(join(directory, 'watches'));

if (process.env.PREVIEW_SCENARIO === 'legacy') {
  const hash = (value) => createHash('sha256').update(value).digest('hex');
  const host = hash('watcher-preview-host').slice(0, 12) + '.invalid';
  const catalog = new Map();

  function agent(key, en, zh, parent) {
    catalog.set(key, {
      host, id: hash('preview-' + key),
      title: { en, 'zh-Hant': zh },
      labels: parent ? { 'paseo.parent-agent-id': catalog.get(parent).id } : {},
    });
  }
  agent('harbor', 'Harbor coordinator', '港灣協調代理');
  agent('intake', 'Intake agent', '收件代理', 'harbor');
  agent('delivery', 'Delivery agent', '交付代理', 'harbor');
  agent('lighthouse', 'Lighthouse coordinator', '燈塔協調代理');
  agent('west', 'West agent', '西區代理');
  agent('east', 'East agent', '東區代理');

  const sentences = Array.from({ length: 17 }, (_, index) =>
    `Record ${index + 1} · Synthetic event content for the isolated scroll check.`).concat('End of event.');
  const examples = [
    ['intake', 'east', 'context', '02', '16:48'],
    ['lighthouse', 'west', 'idle', '02', '16:42'],
    ['harbor', 'east', 'waiting', '02', '16:36'],
    ['delivery', 'west', 'expired', '02', '16:20'],
    ['intake', 'west', 'idle', '02', '16:05'],
    ['seat', null, 'unwait', '02', '15:58'],
    ['lighthouse', 'east', 'waiting', '02', '15:35'],
    ['harbor', 'west', 'context', '02', '15:14'],
    ['delivery', 'east', 'idle', '02', '14:02'],
    ['seat', 'west', 'context', '01', '17:54'],
    ['lighthouse', 'west', 'idle', '01', '16:42'],
    ['intake', 'east', 'waiting', '01', '15:19'],
  ];

  const events = await Promise.all(examples.map(async ([registrar, subject, kind, day, clock], index) => {
    const time = new Date(`2000-12-${day}T${clock}:00+08:00`).toISOString().replace('.000Z', 'Z');
    const watch = 'w-' + hash(`preview-watch-${index}`).slice(0, 6);
    if (kind === 'unwait') return `${time} UNWAIT watch=${watch} id=preview reason=synthetic`;
    const recipient = catalog.get(registrar);
    await writeFile(join(directory, 'watches', watch + '.json'), JSON.stringify({
      id: watch, target: catalog.get(subject).id, host,
      created_at: '2000-01-01T00:00:00Z',
      alert_to: recipient?.id ?? 'seat', alert_to_host: host,
    }));
    if (kind === 'waiting') return `${time} WAIT watch=${watch} id=preview for=readiness every=1 box=2`;
    const arrow = (recipient?.id.slice(0, 8) ?? 'seat') + '@' + host;
    const text = kind === 'context' ? sentences.join(index === 7 ? ' ' : '\u2028') : 'Synthetic event';
    return `${time} ALERT watch=${watch} cond=${kind} -> ${arrow}: ${text}`;
  }));
  await writeFile(join(directory, 'alerts.log'), events.slice().reverse().join('\n') + '\n');
  await writeFile(join(directory, 'catalog.json'), JSON.stringify([...catalog.values()]));
} else {
  await seedHistory();
}
const scenario = process.env.PREVIEW_HEALTH_SCENARIO ?? 'fresh';
const scenarios = ['fresh', 'stale', 'degraded', 'missing', 'unreadable', 'reason', 'unknown'];
if (!scenarios.includes(scenario)) throw new Error('Unknown PREVIEW_HEALTH_SCENARIO');
const fixtureNow = Math.floor(Date.now() / 60_000) * 60_000;
const stamp = minutes => new Date(fixtureNow - minutes * 60_000).toISOString();
if (scenario !== 'missing') {
  const heartbeat = scenario === 'unreadable' ? '{' : JSON.stringify({ finished: stamp(scenario === 'stale' ? 42 : 2), result: scenario === 'degraded' ? 'error' : 'ok' });
  await writeFile(join(directory, 'heartbeat.json'), heartbeat);
}
await writeFile(join(directory, 'gap.json'), JSON.stringify({ from: stamp(45), to: stamp(26), minutes: 19 }));
await writeFile(join(directory, '.watcher-preview'), 'synthetic\n');

async function seedHistory() {
  const now = Math.floor(Date.now() / 60_000) * 60_000;
  const at = minutes => new Date(now - minutes * 60_000).toISOString().replace('.000Z', 'Z');
  const seeded = process.env.PREVIEW_AGENT_IDS;
  const ids = seeded?.split(',') ?? [];
  if (seeded && (ids.length !== 2 || ids[0] === ids[1] || ids.some(id => !/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(id)))) {
    throw new Error('PREVIEW_AGENT_IDS must be two distinct isolated agent IDs, target then registrar');
  }
  const [targetId, registrarId] = ids;
  const identity = (id, host, en, zh, labels = {}) => ({ id, host, title: { en, 'zh-Hant': zh }, labels });
  const harbor = identity(registrarId ?? 'demo-harbor', registrarId ? 'local' : 'demo-desk.invalid',
    'Harbor coordinator', '港灣協調');
  const intake = identity('demo-intake', harbor.host, 'Intake coordinator', '收件協調',
    { 'paseo.parent-agent-id': harbor.id });
  const lamp = identity('demo-lamp', 'demo-desk.invalid', 'Lighthouse coordinator', '燈塔協調');
  const registrars = [harbor, intake, lamp];
  const roles = ['潮汐', '珊瑚', '白鷺', '銀杉', '海風', '松影', '雲雀'];
  const watches = Array.from({length: 250}, (_, index) => {
    const active = index < 19;
    const wait = index < 12 ? {
      id: 'current-' + index, for: index % 2 ? '測試結果' : '資料匯入回覆',
      registered_at: at(index === 3 ? 7 : 56), next_look: at(-6), box_until: at(-29), looks: index % 4
    } : undefined;
    return {
      id: 'w-' + (index + 1).toString(16).padStart(6, '0'),
      target: index === 0 && targetId ? targetId : 'demo-agent-' + (index + 1), target_name: roles[index % roles.length] + '代理 ' + (index + 1),
      host: (index === 0 && targetId) || index === 2 ? 'local' : ['demo-coast.invalid', 'demo-hill.invalid', 'demo-bay.invalid'][index % 3],
      alert_to: registrars[index % 3].id,
      alert_to_host: registrars[index % 3].host, alert_on: index % 3 === 0 ? ['idle', 'waiting', 'context'] : ['idle', 'expired'],
      created_at: at(active ? 300 : 20160),
      expire_at: at(active ? -70 - index : index === 25 ? 18 : 1500 + index * 19),
      status: active ? 'active' : 'stopped', stop_reason: active ? undefined : (process.env.PREVIEW_HEALTH_SCENARIO === 'unknown' ? undefined : 'expired'), last_obs: index % 7 === 6 ? undefined : (wait ? 'waiting pending=0' : 'idle pending=0'),
      last_tick: index % 7 === 6 ? undefined : at(active ? index === 0 ? 0 : 3 : 1500 + index * 19),
      ctx_last: index % 3 === 0 ? {pct: index === 0 ? 68 : 36, used: 68000} : index === 2 ? {used: 12800} : undefined,
      ctx_pct: 80, wait
    };
  });
  const childRegistrar = watches[1];
  watches[34].alert_to = childRegistrar.target;
  watches[34].alert_to_host = childRegistrar.host;
  const log = (watchIndex, kind, minutes, message) => {
    const watch = watches[watchIndex];
    return { watch, kind, time: at(minutes), message };
  };
  const events = [
    log(0,'context',1,'上下文使用量曾達 81%。'),
    log(1,'look',4,'已查看等待中的測試結果。'),
    log(3,'wait',7,'登記等待測試結果。'),
    log(4,'unwait',11,'測試結果已收到，結束等待。'),
    log(5,'idle',14,'代理已閒置 20 分鐘。'),
    log(25,'expired',18,'此看守已到期。'),
  ];
  const cycle = ['wait','look','idle','unwait','context','renew','expired','ack','stop','send-failed','channel'];
  for (let index = 0; index < 90; index++) {
    const watch = index + 30;
    const start = 1600 + watch * 19;
    for (const [kind, offset] of [['wait',42],['look',21],['unwait',7]]) {
      events.push(log(watch,kind,start + offset,'測試回覆確認'));
    }
  }
  for (let index = 0; index < 55; index++) {
    const kind = cycle[index % cycle.length];
    const target = kind === 'expired' || kind === 'stop' ? 160 + index : index % 19;
    events.push(log(target, kind, 32 + index * 3, '測試工作進度'));
  }
  const kinds = { idle: 93, waiting: 16, 'ends-soon': 10, 'continuity-note-request': 7, expired: 4, context: 3 };
  const noticeText = { idle:'代理已閒置 20 分鐘。', waiting:'等待中的項目已到預定查看時間。', 'ends-soon':'看守將於 10 分鐘後到期。', 'continuity-note-request':'請整理續接筆記。', expired:'此看守已到期。', context:'上下文已達提醒門檻。' };
  const journal = Object.entries(kinds).flatMap(([kind, count], rank) =>
    Array.from({length: count}, (_, index) => ({
      source: 'watcher', id: (rank * 1000 + index + 1).toString(16).padStart(32,'0'),
      status: 'logged', kind, recipient: index % 2 === 0 ? lamp.id : intake.id, recipient_host: index % 2 === 0 ? lamp.host : intake.host,
      time: at([2,5,9,13,16,20][rank] + index * (36 + rank * 11)), message: noticeText[kind]
    })));

  const lines = events.map(({ watch, kind, time, message }, index) => {
    const key = 'watch=' + watch.id;
    const active = index < 6;
    const waitId = active && watch.wait ? watch.wait.id : 'older-' + watch.id.slice(2);
    const stamp = time + ' ';
    switch (kind) {
      case 'wait': return stamp + `WAIT ${key} id=${waitId} for=${message} every=15 box=90`;
      case 'look': return stamp + `LOOK ${key} id=${waitId} looks=1`;
      case 'unwait': return stamp + `UNWAIT ${key} id=older-${watch.id.slice(2)} reason=${message}`;
      case 'stop': return stamp + `STOP ${key} reason=${message}`;
      case 'ack': return stamp + `ACK ${key} cond=idle count=1`;
      case 'send-failed': return stamp + `SEND-FAILED ${key} cond=idle: ${message}`;
      case 'channel': return stamp + `CHANNEL-WAKE holder=${watch.alert_to.slice(0, 8)} kind=handover`;
      case 'renew': return stamp + `RENEW ${key} until=${watch.expire_at}`;
      default: return stamp + `ALERT ${key} cond=${kind} -> ${watch.alert_to.slice(0, 8)}@${watch.alert_to_host}: ${message}`;
    }
  });
  const targets = watches.map((watch, index) =>
    identity(watch.target, watch.host, `Demo agent ${index + 1}`, watch.target_name));
  await Promise.all(watches.map(watch => writeFile(join(directory, 'watches', watch.id + '.json'), JSON.stringify(watch))));
  await writeFile(join(directory, 'alerts.log'), lines.sort().join('\n') + '\n');
  await writeFile(join(directory, 'service-notices.jsonl'), journal.map(row => JSON.stringify(row)).join('\n') + '\n');
  await writeFile(join(directory, 'catalog.json'), JSON.stringify([...registrars, ...targets]));
  await writeFile(join(directory, 'agent-lifecycle.json'), JSON.stringify([
    { id: harbor.id, status: 'closed', archivedAt: at(60) },
    { id: watches[2].target, status: 'closed', archivedAt: null },
  ]));
}
