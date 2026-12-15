// Hand-picked places near each station, from public/data/picks.json. The
// file is fetched once, the first time anyone asks, and every later call
// shares it.
// Our place type is called Pick in types.ts; here it is Place, so that
// TypeScript's own Pick utility stays usable.
import type { Pick as Place, PickCategory, PicksFile } from './types';

type Fetch = (url: string) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

/** One place near a station, with its walk. */
export interface NearPick {
  place: Place;
  walkMinutes: number;
  source: { name: string; url: string } | undefined;
}

export interface PickSource {
  /** Places near the station, grouped by tab, best first. [] for a station with none. */
  picksFor(stationId: string): Promise<NearPick[]>;
}

export function createPickSource(url: string, fetchFile: Fetch): PickSource {
  let loading: Promise<PicksFile> | null = null;
  function load(): Promise<PicksFile> {
    loading ??= fetchFile(url)
      .then((res) => {
        if (!res.ok) throw new Error(`Could not load places (HTTP ${res.status})`);
        return res.json() as Promise<PicksFile>;
      })
      .catch((err: unknown) => {
        loading = null;
        throw err;
      });
    return loading;
  }
  return {
    async picksFor(stationId) {
      const file = await load();
      const near = file.stations[stationId];
      if (!Array.isArray(near)) return [];
      return near.map(([i, walk]) => ({
        place: file.places[i],
        walkMinutes: walk,
        source: file.sources[file.places[i].src],
      }));
    },
  };
}

const source = createPickSource(`${import.meta.env.BASE_URL}data/picks.json`, (url) => fetch(url));

/** Places near the station, from public/data/picks.json, which is fetched once. */
export function picksFor(stationId: string): Promise<NearPick[]> {
  return source.picksFor(stationId);
}

/** Cuisines that come first in the filter, in this order. */
export const CUISINE_ORDER = ['Japanese', 'Italian', 'Local', 'Malay', 'Korean', 'Chinese'];

/** The cuisines among `picks`, the main ones first, then the rest A to Z. */
export function cuisinesOf(picks: NearPick[]): string[] {
  const all = [...new Set(picks.map((p) => p.place.cuisine))];
  const rank = (c: string) => {
    const i = CUISINE_ORDER.indexOf(c);
    return i === -1 ? CUISINE_ORDER.length : i;
  };
  return all.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** The picks in one tab, optionally of one cuisine ('' for all). */
/** Cuisines the Western tab shows. They stay in the Food tab too. */
export const WESTERN_CUISINES = ['Western'];

/** A tab of picks: a category, or Western (food in WESTERN_CUISINES). */
export type PickTab = PickCategory | 'western';

export function filterPicks(picks: NearPick[], tab: PickTab, cuisine = ''): NearPick[] {
  const inTab =
    tab === 'western'
      ? (p: NearPick) => p.place.cat === 'food' && WESTERN_CUISINES.includes(p.place.cuisine)
      : (p: NearPick) => p.place.cat === tab;
  return picks.filter((p) => inTab(p) && (cuisine === '' || p.place.cuisine === cuisine));
}

/** "★ 4.5 · 1.2k reviews", or '' when there is no rating. */
export function ratingText(p: Place): string {
  if (p.rating === undefined || !p.reviews) return '';
  const n = p.reviews >= 1000 ? `${(p.reviews / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(p.reviews);
  return `★ ${p.rating.toFixed(1)} · ${n} Google reviews`;
}

export type { PickCategory };

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Index into Pick.hours (Monday 0) of the current day in Singapore. */
export function sgDayIndex(now = new Date()): number {
  const sg = new Date(now.getTime() + 8 * 3600_000);
  return (sg.getUTCDay() + 6) % 7;
}

/** "Today 11:30 am to 10 pm", "Closed today", or '' without hours. */
export function todayText(p: Place, now = new Date()): string {
  const h = p.hours?.[sgDayIndex(now)];
  if (!h) return '';
  return /^closed$/i.test(h) ? 'Closed today' : `Today ${h}`;
}

/** The week's hours, one line a day, for a tooltip. */
export function weekText(p: Place): string {
  return (p.hours ?? []).map((h, i) => `${DAYS[i]}: ${h}`).join('\n');
}
