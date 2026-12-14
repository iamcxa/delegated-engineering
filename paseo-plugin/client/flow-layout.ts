import type { FlowWorkflow } from '../shared/flow.ts';

export const K = { LX: 112, HW: 130, X0: 258, SW: 100, SH: 40, PITCH: 112, TOP: 38, ARC: 30, MH: 54, PADB: 8, HEADW: 740, HEADH: 52, TOP0: 12, TRK: 18, CHIP: 112, PANEL: 326, TAG: 18, MINZOOM: 0.6 } as const;

export type Point = [number, number];
export type Box = { x: number; y: number; w: number; h: number };
export type FlowLink = { id: string; wf: string; stage: string; to: string; wait: boolean; label: string; results: string[] };
export type PlacedLink = FlowLink & {
  port?: Box & { cx: number }; chipX: number; sx: number; ax: number; xr: number; rAbove: boolean; gap: number; entry: number;
  fpts: Point[]; fl: { x: number; y: number }; rpts?: Point[]; rl?: { x: number; y: number }; resultLabel: string;
};
export type Lane = {
  flow: FlowWorkflow; i: number; open: boolean; T: number; H: number; xs: number[]; slotX: number; lastRight: number;
  pos: Box[]; chip: Box; out: PlacedLink[]; inn: PlacedLink[];
};
export type Layout = { lanes: Lane[]; links: PlacedLink[]; OUTX: number; RX: number; world: { w: number; h: number } };

export const flowTitle = (name: string) => `${name} 流程`;
export const textWide = (text: string, size = 12) => [...text].reduce((sum, letter) => sum + (letter.charCodeAt(0) < 0x2e80 ? size * 0.58 : size), 0);

export function linksOf(flows: FlowWorkflow[]): FlowLink[] {
  return flows.flatMap(flow => flow.stages.flatMap(stage => {
    const target = flows.find(other => other.name === stage.calls);
    if (!target || target.name === flow.name) return [];
    const wait = stage.wait === true;
    return [{ id: `h:${flow.name}:${stage.name}`, wf: flow.name, stage: stage.name, to: target.name, wait,
      label: `${flow.name} 的 ${stage.name}：交給 ${target.name}，${wait ? '等結果' : '交出去就結束'}`, results: target['output-results'] ?? [] }];
  }));
}

export function layout(flows: FlowWorkflow[], shut: Record<string, boolean>): Layout {
  const lanes: Lane[] = flows.map((flow, i) => {
    const n = flow.stages.length;
    const xs = flow.stages.map((_, j) => K.X0 + j * K.PITCH);
    const slotX = K.X0 + Math.max(0, n - 1) * K.PITCH;
    if (n) xs[n - 1] = slotX + 58;
    return { flow, i, open: !shut[flow.name], T: 0, H: 0, xs, slotX, lastRight: (n ? xs[n - 1] : K.X0) + K.SW, pos: [], chip: { x: 0, y: 0, w: K.CHIP, h: 58 }, out: [], inn: [] };
  });
  const at = new Map(lanes.map(lane => [lane.flow.name, lane]));
  const OUTX = Math.max(K.X0 + 400, ...lanes.map(lane => lane.lastRight)) + 22;
  const RX = OUTX + K.CHIP + 12;
  const links: PlacedLink[] = linksOf(flows).map(link => ({ ...link, chipX: 0, sx: 0, ax: 0, xr: 0, rAbove: false, gap: 0, entry: 0, fpts: [], fl: { x: 0, y: 0 },
    resultLabel: `結果回來：${link.results.length ? link.results.join('／') : '沒有結果值'}` }));
  for (const link of links) {
    at.get(link.wf)!.out.push(link);
    at.get(link.to)!.inn.push(link);
  }
  for (const lane of lanes) {
    // The open-entrance tag takes a row of the lane head, which only the hand-off chips' room otherwise leaves free.
    const tagRow = lane.flow['input-from']?.includes('any') ? K.TAG : 0;
    lane.H = lane.open ? K.TOP + K.SH + K.ARC + (lane.out.length ? K.MH : tagRow) + K.PADB : K.HEADH;
    lane.out.forEach((link, k) => {
      if (lane.open) {
        const same = lane.out.filter(other => other.stage === link.stage);
        const centre = lane.xs[lane.flow.stages.findIndex(stage => stage.name === link.stage)] + K.SW / 2;
        const nth = same.indexOf(link);
        link.port = { cx: centre + (nth - (same.length - 1) / 2) * 36, x: 0, y: 0, w: 30, h: 24 };
        link.port.x = link.port.cx - 15;
        link.chipX = centre - (same.length * 124 - 6) / 2 + nth * 124;
        link.sx = link.port.cx - 5;
      } else {
        link.sx = K.LX + 170 + 30 * k;
        link.ax = link.sx + 15;
      }
    });
    lane.inn.forEach((link, k) => { link.entry = k; });
  }
  const back = links.filter(link => link.wait);
  back.forEach((link, j) => {
    const caller = at.get(link.wf)!;
    link.rAbove = caller.i < at.get(link.to)!.i;
    link.xr = RX + 12 + 10 * j;
    if (caller.open) link.ax = link.rAbove ? link.port!.cx + 5 : caller.xs[caller.flow.stages.findIndex(stage => stage.name === link.stage)] + K.SW * 0.7;
    link.gap = link.rAbove ? caller.i : caller.i - 1;
  });
  const tracks: { at: number; id: string }[][] = lanes.map(() => []);
  for (const link of links) tracks[at.get(link.wf)!.i].push({ at: link.sx, id: `${link.id}#f` });
  for (const link of back) tracks[link.gap].push({ at: link.ax, id: `${link.id}#r` });
  const track = new Map<string, { gap: number; order: number }>();
  tracks.forEach((list, gap) => list.sort((a, b) => a.at - b.at).forEach((item, order) => track.set(item.id, { gap, order })));
  let y: number = K.TOP0;
  const gapTop: number[] = [];
  for (const lane of lanes) {
    lane.T = y;
    y += lane.H;
    gapTop[lane.i] = y;
    y += 14 + K.TRK * Math.max(4, tracks[lane.i].length);
  }
  const trackY = (id: string) => { const found = track.get(id)!; return gapTop[found.gap] + 12 + K.TRK * found.order + K.TRK / 2; };
  for (const lane of lanes) {
    lane.pos = lane.flow.stages.map((_, j) => ({ x: lane.xs[j], y: lane.T + K.TOP, w: K.SW, h: K.SH }));
    lane.chip = { x: OUTX, y: lane.T + K.TOP + K.SH / 2 - 29, w: K.CHIP, h: 58 };
    for (const link of lane.out) if (link.port) link.port.y = lane.T + K.TOP + K.SH + K.ARC;
  }
  const uprights: { x: number; y1: number; y2: number; link: PlacedLink }[] = [];
  const spans = new Map<PlacedLink, { f: [number, number, number]; r?: [number, number, number] }>();
  links.forEach((link, nth) => {
    const from = at.get(link.wf)!, to = at.get(link.to)!;
    const bottom = link.port ? link.port.y + link.port.h : from.T + K.HEADH;
    const enter = Math.min(to.T + 16 + 12 * link.entry, to.T + to.H - 8);
    const channel = K.LX - 10 - 8 * (nth % 12);
    const run = trackY(`${link.id}#f`);
    link.fpts = [[link.sx, bottom], [link.sx, run], [channel, run], [channel, enter], [K.LX, enter]];
    spans.set(link, { f: [channel, link.sx, run] });
    if (link.wait) {
      const [cx, cy] = to.open ? [OUTX + K.CHIP, to.T + K.TOP + K.SH / 2] : [K.LX + K.HEADW, to.T + K.HEADH / 2];
      const home = trackY(`${link.id}#r`);
      const end = from.open ? (link.rAbove ? bottom : from.T + K.TOP) : link.rAbove ? from.T + K.HEADH : from.T;
      link.rpts = [[cx, cy], [link.xr, cy], [link.xr, home], [link.ax, home], [link.ax, end]];
      spans.get(link)!.r = [link.ax, link.xr, home];
    }
    for (const points of [link.fpts, link.rpts ?? []]) {
      for (let i = 0; i < points.length - 1; i += 1) {
        if (points[i][0] === points[i + 1][0]) uprights.push({ x: points[i][0], y1: Math.min(points[i][1], points[i + 1][1]), y2: Math.max(points[i][1], points[i + 1][1]), link });
      }
    }
  });
  const placed: { a: number; b: number; y: number }[] = [];
  const place = (label: string, [p, q, level]: [number, number, number], link: PlacedLink) => {
    const wide = textWide(label) + 16, high = 18, x1 = Math.min(p, q), x2 = Math.max(p, q), centre = (x1 + x2) / 2;
    const tries = [0];
    for (let off = 22; off < x2 - x1; off += 22) tries.push(off, -off);
    const free = (cx: number) => {
      const a = cx - wide / 2, b = cx + wide / 2;
      if (a < x1 + 6 || b > x2 - 6) return false;
      if (uprights.some(up => up.link !== link && up.x > a - 3 && up.x < b + 3 && up.y1 < level + high / 2 && up.y2 > level - high / 2)) return false;
      return !placed.some(other => a < other.b + 4 && b > other.a - 4 && Math.abs(level - other.y) < high + 2);
    };
    const x = centre + (tries.find(off => free(centre + off)) ?? Math.max(0, x1 + 6 + wide / 2 - centre));
    placed.push({ a: x - wide / 2, b: x + wide / 2, y: level });
    return { x, y: level };
  };
  for (const link of links) {
    const span = spans.get(link)!;
    link.fl = place(link.label, span.f, link);
    if (span.r) link.rl = place(link.resultLabel, span.r, link);
  }
  return { lanes, links, OUTX, RX, world: { w: RX + 12 + 10 * back.length + 26, h: y + 110 } };
}
