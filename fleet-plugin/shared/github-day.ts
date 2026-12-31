export function dayKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function daysThrough(today: Date, length: number) {
  return Array.from({ length }, (_, index) =>
    dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + index - length + 1)));
}
