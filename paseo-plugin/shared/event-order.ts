type Order = { id: number | string; time?: string; cardEvent?: object };

export function compareEvents(a: Order, b: Order): number {
  const at = (event: Order) => event.time ? Date.parse(event.time) : -Infinity;
  return at(b) - at(a) || (typeof a.id === 'number' && typeof b.id === 'number'
    ? a.id - b.id : rowKey(a).localeCompare(rowKey(b)));
}

export function rowKey(event: Order): string {
  return event.cardEvent ? String(event.id) : typeof event.id === 'number' ? String(event.id) : 'journal-' + event.id;
}
