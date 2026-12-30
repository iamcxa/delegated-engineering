// How a large picture stands in the room it has. `near`: 0 all of it, 1 and 2 nearer. `x`, `y`: how far the room has
// moved over what is drawn.
export type Size = { width: number; height: number };
export type Spot = { x: number; y: number };
export type View = Spot & { near: number };
const nearest = 2;

export function scaleOf(picture: Size, room: Size, near: number, phone: boolean) {
  const [wide, high] = [room.width / picture.width, room.height / picture.height];
  const whole = Math.min(1, wide, high);
  if (!near) return whole;
  // A long page or a wide strip fills the room the other way, or nearer would still be too small to read.
  const filled = Math.min(1, Math.max(wide, high));
  if (!phone) return Math.max(whole * 1.6, filled) * (near === 1 ? 1 : 1.5625);
  // A whole computer screen: a finger's room shows a part of it, at the size its text was made for.
  const read = picture.width > picture.height ? (0.93 * Math.min(picture.width, 1440)) / picture.width : 0;
  return Math.min(2, Math.max(filled, read) * (near === 1 ? 1 : 1.7));
}

// A very small picture stays as it is.
export const canNear = (picture: Size, room: Size, near: number, phone: boolean) =>
  near < nearest &&
  (picture.width > room.width / 2 || picture.height > room.height / 2) &&
  scaleOf(picture, room, near + 1, phone) > scaleOf(picture, room, near, phone);

const along = (at: number, drawn: number, room: number) =>
  drawn <= room ? (drawn - room) / 2 : Math.min(Math.max(at, 0), drawn - room);
export function drawnAt(picture: Size, room: Size, view: View, phone: boolean) {
  const scale = scaleOf(picture, room, view.near, phone);
  const [width, height] = [picture.width * scale, picture.height * scale];
  return { width, height, x: along(view.x, width, room.width), y: along(view.y, height, room.height) };
}

// A phone shows a wide picture nearer from the start, from its upper left corner.
export const beginning = (picture: Size, room: Size, phone: boolean): View => ({
  near: phone && canNear(picture, room, 0, phone) ? 1 : 0,
  x: 0,
  y: 0,
});

// What stood at `spot` of the room, or in its middle, stands in the middle afterwards.
export function turned(picture: Size, room: Size, view: View, near: number, phone: boolean, spot?: Spot): View {
  const { x, y } = drawnAt(picture, room, view, phone);
  const grown = scaleOf(picture, room, near, phone) / scaleOf(picture, room, view.near, phone);
  const [across, down] = [spot?.x ?? room.width / 2, spot?.y ?? room.height / 2];
  return { near, x: (x + across) * grown - room.width / 2, y: (y + down) * grown - room.height / 2 };
}
