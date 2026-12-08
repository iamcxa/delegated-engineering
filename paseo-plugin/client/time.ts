// The viewer's own time zone, read at each call so the date, the clock and the offset label always agree.
const two = (value: number) => String(value).padStart(2, '0');

function zoneLabel(time: Date) {
  const east = -time.getTimezoneOffset();
  const hours = Math.floor(Math.abs(east) / 60);
  const minutes = Math.abs(east) % 60;
  return 'UTC' + (east < 0 ? '-' : '+') + hours + (minutes ? ':' + String(minutes).padStart(2, '0') : '');
}

type AgePart = { key: 'compactNow' | 'compactMinutes' | 'compactHours' | 'compactDays'; count: number };

function relativeParts(age: number): AgePart[] | undefined {
  if (age < 0) return;
  if (age === 0) return [{ key: 'compactNow', count: 0 }];
  if (age < 60) return [{ key: 'compactMinutes', count: age }];

  const totalHours = Math.floor(age / 60);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const minutes = age % 60;
  const parts: AgePart[] = [];
  if (days) parts.push({ key: 'compactDays', count: days });
  if (hours) parts.push({ key: 'compactHours', count: hours });
  if (!days && minutes) parts.push({ key: 'compactMinutes', count: minutes });
  return parts;
}

export function watchTime(value: string | number, now: number) {
  const time = new Date(value);
  if (!Number.isFinite(time.getTime())) return;
  const date = `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`;
  const precise = `${two(time.getHours())}:${two(time.getMinutes())}:${two(time.getSeconds())}`;
  const age = Math.floor((now - time.getTime()) / 60_000);
  return {
    exact: `${date} ${precise} ${zoneLabel(time)}`,
    absolute: `${date} ${precise.slice(0, 5)}`,
    relative: relativeParts(age),
  };
}

export function healthStatus(health: { state: 'complete' | 'missing' | 'unreadable'; finished?: string; result?: string } | undefined, now: number) {
  if (!health) return 'loading';
  if (health.state !== 'complete') return health.state;
  if (!health.finished || !health.result || !Number.isFinite(Date.parse(health.finished)) || Date.parse(health.finished) > now) return 'unreadable';
  if (health.result !== 'ok') return 'degraded';
  return now - Date.parse(health.finished) > 8 * 60_000 ? 'overdue' : 'recent';
}

export function reasonKey(reason?: string) {
  switch (reason) {
    case 'expired': return 'reasonExpired';
    case 'target-gone': return 'reasonTargetGone';
    case 'role-retired': return 'reasonRoleRetired';
    case 'seat-holder-changed': return 'reasonSeatHolderChanged';
    default: return undefined;
  }
}

export function nextRelative(value: string, now: number, locale?: string): string | undefined {
  const minutes = Math.round((Date.parse(value) - now) / 60000);
  if (!Number.isFinite(minutes) || Math.abs(minutes) >= 7 * 24 * 60) return undefined;
  const amount = Math.abs(minutes) < 60 ? minutes : Math.abs(minutes) < 24 * 60 ? Math.round(minutes / 60) : Math.round(minutes / (24 * 60));
  const unit = Math.abs(minutes) < 60 ? 'minute' : Math.abs(minutes) < 24 * 60 ? 'hour' : 'day';
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(amount, unit);
}

export function scheduleTime(value: string | number, now: number, zone: string, locale?: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return;
  const formatter = new Intl.DateTimeFormat(locale, { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const exactFormatter = new Intl.DateTimeFormat(locale, { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  return { absolute: formatter.format(date).replace(/\s/g, '\u00a0'), exact: `${exactFormatter.format(date)} ${zone}`, relative: nextRelative(date.toISOString(), now, locale) };
}
