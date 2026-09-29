export class FootballError extends Error {}
// nflverse and Sleeper publish evolving JSON schemas. Preserve provider fields.
export type Data = Record<string, any>;
export interface SeasonData {
  games: Data[];
  records: Data[];
  excluded_rows: number;
}
export const MiB = 1024 * 1024;
export function integer(
  value: unknown,
  label: string,
  min: number,
  max: number,
): number {
  if (value === "" || value === null || typeof value === "boolean")
    throw new FootballError(`Invalid ${label}`);
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new FootballError(`Invalid ${label}`);
  return n;
}
export function identifier(value: unknown, label = "identifier"): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(value))
    throw new FootballError(`Invalid ${label}`);
  return value;
}
export const canonical = (team: string): string =>
  ({ OAK: "LV", SD: "LAC", STL: "LA", JAC: "JAX", WSH: "WAS" })[team] || team;
export const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
export const round = (value: number, places = 2) =>
  Math.round((value + Number.EPSILON) * 10 ** places) / 10 ** places;

export function historyShard(id: string) {
  let hash = 0;
  for (const c of id) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) | 0;
  return `history_${(hash >>> 0) % 32}`;
}
