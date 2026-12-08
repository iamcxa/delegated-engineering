export function activityDayKey(timeZone: string) {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return (time?: string) => {
    const stamp = time ? Date.parse(time) : NaN;
    return Number.isFinite(stamp) ? format.format(stamp) : '';
  };
}
