// Builds public/data/picks.json from the hand-picked list in
// scripts/picks/places.json.
//
// With GOOGLE_PLACES_API_KEY set, each place is looked up with the Google
// Places API (Text Search, New). That gives its real position, its Google
// rating and review count, and whether it has closed. A place is kept only
// when it is open and clears MIN_RATING from at least MIN_REVIEWS reviews.
// Places Google cannot match (often a stall listed only as its food centre)
// are kept only when an unpaid guide (Michelin, 50 Best) recommends them.
// Each answer is saved in data/raw/picks/, so a second run makes no calls;
// delete a file to look that place up again.
//
// Without the key, the hand-entered positions are used and nothing is
// filtered.
//
// Every place goes to each station within MAX_WALK walking minutes.
//
// Run with `npm run data:picks`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Pick, PickCategory, PicksFile, StationsFile } from '../src/lib/types.ts';

export const SOURCE_PATH = 'scripts/picks/places.json';
export const STATIONS_PATH = 'public/data/stations.json';
export const CACHE_DIR = 'data/raw/picks';
export const OUT_PATH = 'public/data/picks.json';
export const MAX_WALK = 10;
/** Places whose typical spend per person is more than this go in the Fancy tab. */
export const MAX_SPEND = 60;
/** Places whose typical spend per person is more than this are left out. */
export const MAX_FANCY = 100;

/** Typical spend per person: the middle of a "$20–30" range, or the "$100+" floor. */
export function typicalSpend(cost: string | undefined): number | null {
  const n = (cost ?? '').match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (n.length === 0) return null;
  return n.reduce((a, b) => a + b, 0) / n.length;
}
export const MIN_RATING = 4.2;
export const MIN_REVIEWS = 150;
/** Sources that take no payment for a listing. */
export const UNPAID_SOURCES = new Set(['bib', 'bib26', 'a50']);

export interface SourcePlace extends Omit<Pick, 'maps'> {
  /** Google Maps link, when known. */
  maps?: string;
  lat: number;
  lng: number;
}
export interface SourceFile {
  sources: PicksFile['sources'];
  places: SourcePlace[];
}

/** What we keep of a Google Places match. */
export interface GoogleMatch {
  name: string;
  lat: number;
  lng: number;
  rating?: number;
  reviews?: number;
  status?: string;
  maps?: string;
}

/** Walking minutes: straight-line distance × 1.3 at 5 km/h, rounded up. */
export function walkMinutes(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  return Math.max(1, Math.ceil((metres(a, b) * 1.3) / 83.3));
}

export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = 6371000;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

/** Lower-case words of a name, without punctuation or filler words. */
export function nameWords(name: string): string[] {
  const filler = new Set(['the', 'restaurant', 'singapore', 'and', '&', 'eating', 'house', 'cafe', 'bar', 'stall']);
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !filler.has(w));
}

/** True when most of our name's words appear in Google's name. */
export function sameName(ours: string, theirs: string): boolean {
  const a = nameWords(ours.replace(/\(.*\)/, ''));
  const b = new Set(nameWords(theirs));
  if (a.length === 0) return false;
  const hits = a.filter((w) => b.has(w)).length;
  return hits / a.length >= 0.6;
}

export function mapsSearchUrl(p: { name: string; where: string }): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name.replace(/\s*\(.*\)/, '')}, ${p.where}, Singapore`)}`;
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Looks a place up on Google Places, using the saved answer when there is one. */
export async function lookUp(p: SourcePlace, key: string, cacheDir = CACHE_DIR): Promise<GoogleMatch | null> {
  const file = join(cacheDir, `${slug(p.name)}.json`);
  let body: { places?: Record<string, any>[] };
  if (existsSync(file)) {
    body = JSON.parse(readFileSync(file, 'utf8'));
  } else {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask':
          'places.displayName,places.location,places.rating,places.userRatingCount,places.businessStatus,places.googleMapsUri,places.formattedAddress',
      },
      body: JSON.stringify({
        textQuery: `${p.name.replace(/\s*\(.*\)/, '')}, ${p.where}, Singapore`,
        regionCode: 'SG',
        maxResultCount: 5,
        locationBias: { circle: { center: { latitude: p.lat, longitude: p.lng }, radius: 800 } },
      }),
    });
    if (!res.ok) throw new Error(`Google Places: HTTP ${res.status} for ${p.name}: ${await res.text()}`);
    body = (await res.json()) as typeof body;
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(file, JSON.stringify(body, null, 1));
  }
  for (const g of body.places ?? []) {
    const name: string = g.displayName?.text ?? '';
    const at = { lat: g.location?.latitude, lng: g.location?.longitude };
    if (!sameName(p.name, name) || metres(p, at) > 1500) continue;
    return {
      name,
      ...at,
      rating: g.rating,
      reviews: g.userRatingCount,
      status: g.businessStatus,
      maps: g.googleMapsUri,
    };
  }
  return null;
}

export type Verdict = 'kept' | 'closed' | 'low rating' | 'few reviews' | 'not on Google' | 'too pricey';

/** Whether a place stays, given its Google match. */
export function judge(p: SourcePlace, g: GoogleMatch | null): Verdict {
  if (!g) return UNPAID_SOURCES.has(p.src) ? 'kept' : 'not on Google';
  if (g.status && g.status !== 'OPERATIONAL') return 'closed';
  if ((g.reviews ?? 0) < MIN_REVIEWS) return UNPAID_SOURCES.has(p.src) ? 'kept' : 'few reviews';
  if ((g.rating ?? 0) < MIN_RATING) return 'low rating';
  return 'kept';
}

const CAT_ORDER: PickCategory[] = ['food', 'fancy', 'dessert', 'drinks', 'bars'];

export function buildPicks(
  source: SourceFile,
  stations: StationsFile['stations'],
  google: Map<string, GoogleMatch | null> | null,
  today: string,
): { file: PicksFile; dropped: [string, Verdict][] } {
  const places: Pick[] = [];
  const spots: { lat: number; lng: number }[] = [];
  const dropped: [string, Verdict][] = [];
  for (const p of source.places) {
    const spend = typicalSpend(p.cost) ?? 0;
    // "$100+" is open-ended, so it counts as over $100.
    if (spend > MAX_FANCY || (spend >= MAX_FANCY && p.cost?.endsWith('+'))) {
      dropped.push([p.name, 'too pricey']);
      continue;
    }
    const g = google ? (google.get(p.name) ?? null) : null;
    if (google) {
      const verdict = judge(p, g);
      if (verdict !== 'kept') {
        dropped.push([p.name, verdict]);
        continue;
      }
    }
    const { lat, lng, ...rest } = p;
    const pick: Pick = { ...rest, maps: g?.maps ?? p.maps ?? mapsSearchUrl(p) };
    if (spend > MAX_SPEND) pick.cat = 'fancy';
    if (g?.rating !== undefined && (g.reviews ?? 0) > 0) {
      pick.rating = g.rating;
      pick.reviews = g.reviews;
    }
    places.push(pick);
    spots.push(g ? { lat: g.lat, lng: g.lng } : { lat, lng });
  }
  const byStation: PicksFile['stations'] = {};
  for (const s of stations) {
    const near: [number, number][] = [];
    spots.forEach((spot, i) => {
      const w = walkMinutes(s, spot);
      if (w <= MAX_WALK) near.push([i, w]);
    });
    if (near.length === 0) continue;
    // Nearest first within a category; the better rating breaks a tie.
    near.sort(
      (a, b) =>
        CAT_ORDER.indexOf(places[a[0]].cat) - CAT_ORDER.indexOf(places[b[0]].cat) ||
        a[1] - b[1] ||
        (places[b[0]].rating ?? 4.3) - (places[a[0]].rating ?? 4.3),
    );
    byStation[s.id] = near;
  }
  return {
    file: { generated: today, googleChecked: google ? today : '', sources: source.sources, places, stations: byStation },
    dropped,
  };
}

async function main(): Promise<void> {
  const source = JSON.parse(readFileSync(SOURCE_PATH, 'utf8')) as SourceFile;
  const stations = (JSON.parse(readFileSync(STATIONS_PATH, 'utf8')) as StationsFile).stations;
  const key = process.env.GOOGLE_PLACES_API_KEY;
  let google: Map<string, GoogleMatch | null> | null = null;
  if (key) {
    google = new Map();
    for (const p of source.places) google.set(p.name, await lookUp(p, key));
  } else {
    console.warn('GOOGLE_PLACES_API_KEY is not set: using hand-entered positions, no rating check.');
  }
  const { file, dropped } = buildPicks(source, stations, google, new Date().toISOString().slice(0, 10));
  writeFileSync(OUT_PATH, JSON.stringify(file) + '\n');
  for (const [name, why] of dropped) console.log(`dropped: ${name} (${why})`);
  console.log(`${file.places.length} places near ${Object.keys(file.stations).length} stations → ${OUT_PATH}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
