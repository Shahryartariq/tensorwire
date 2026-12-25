/**
 * What the reader has seen, on this device only: the time of the newest story each list showed.
 * The front page lists every story, so it counts for the sections too, but not the other way round.
 */
const HOME = "/";
const key = (path: string) => (path === HOME ? "tensorwire:seen" : `tensorwire:seen:${path}`);

type Store = Pick<Storage, "getItem" | "setItem">;

function read(store: Store, path: string): number {
  const time = Number(store.getItem(key(path)));
  return Number.isFinite(time) && time > 0 ? time : 0;
}

/** The time of the newest story the reader has seen in this list, or 0 on a first visit. */
export function lastSeen(store: Store, path: string): number {
  return Math.max(read(store, HOME), read(store, path));
}

export function rememberSeen(store: Store, path: string, newest: number): void {
  if (newest > read(store, path)) store.setItem(key(path), String(newest));
}
