// Builds public/data/parking.json: carparks near each station, with prices.
//
// Inputs, in data/raw/parking/ (see data/raw/README.md):
// - HDBCarparkInformation.csv: every HDB public carpark with its position
//   (SVY21) and free/night parking rules. HDB rates are fixed by HDB, so the
//   script writes them from RATES_* below.
// - CarparkRates.csv: LTA's list of rates at malls, hotels, offices and
//   attractions. It has names but no positions, so each name is looked up
//   once with OpenStreetMap's Nominatim search and the answer saved in
//   geocode.json. A second run reads the saved answers and makes no calls.
//
// Run with `npm run data:parking`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Carpark, ParkingFile } from '../src/lib/parking.ts';
import type { StationsFile } from '../src/lib/types.ts';
import { distanceMetres, walkMinutes } from './food/places.ts';
import { parseCsv } from './lib/csv.ts';
import { USER_AGENT } from './lib/overpass.ts';
import { svy21ToLatLng } from './lib/svy21.ts';

export const STATIONS_PATH = 'public/data/stations.json';
export const RAW_DIR = 'data/raw/parking';
export const GEOCODE_PATH = `${RAW_DIR}/geocode.json`;
export const OUT_PATH = 'public/data/parking.json';
export const SOURCE =
  'HDB Carpark Information (HDB) and Carpark Rates (LTA), data.gov.sg, Singapore Open Data Licence 1.0. ' +
  'HDB rates from hdb.gov.sg. Building positions: © OpenStreetMap contributors (ODbL), via Nominatim.';

/** HDB carparks are shown up to this far from the station. */
export const HDB_RADIUS_M = 400;
/** Mall and building carparks are shown up to this far: people walk further to a mall. */
export const BUILDING_RADIUS_M = 500;
/** Most carparks shown per station, and most HDB ones among them. */
export const MAX_PER_STATION = 5;
export const MAX_HDB = 2;
/** When nothing is within the radii above, the nearest carparks up to this far are shown instead. */
export const FALLBACK_RADIUS_M = 800;

/** HDB carparks charged the Central Area rate (hdb.gov.sg, short-term parking). */
export const CENTRAL_HDB = new Set([
  'ACB', 'BBB', 'BRB1', 'CY', 'DUXM', 'HLM', 'KAB', 'KAM', 'KAS', 'PRM', 'SLS', 'SR1', 'SR2', 'TPM', 'UCS', 'WCB',
]);

/**
 * Better search words for LTA names that Nominatim misses or matches wrongly.
 * A name changed here must also be deleted from geocode.json to be looked up again.
 */
export const ALIASES: Record<string, string> = {
  'Central ©': 'The Central Clarke Quay',
  'IKEA (Alexandra)': 'IKEA Alexandra',
  'Junction 8 Shopping Centre': 'Junction 8',
  'Paragon Shopping Centre': 'Paragon',
  'Jurong Point Shopping Centre': 'Jurong Point',
  'Lot 1 Shopping Centre': 'Lot One',
  'Compass Point': 'Compass One',
  'Peninsular Plaza': 'Peninsula Plaza',
  'Funan DigitaLife Mall': 'Funan',
  'Mandarin Orchard Singapore': 'Hilton Singapore Orchard',
  'Marina Mandarin Hotel': 'Marina Mandarin',
  'Pan Pacific Hotel': 'Pan Pacific Singapore',
  'Marina Bay Financial Centre Tower 1, 2 ,3 & Marina Bay Link Mall': 'Marina Bay Link Mall',
  'OUB Centre': 'One Raffles Place',
  'Anchorpoint Shopping Centre': 'Anchorpoint',
  'Starhub Centre': 'StarHub Centre',
  'United Square Shopping Mall': 'United Square',
  'Toa Payoh HDB Hub': 'HDB Hub',
  'OG Orchard Point': 'Orchard Point',
  'Wheelock Place': 'Wheelock Place',
  'Singapore Post Centre': 'SingPost Centre',
  'White Sands Shopping Centre': 'White Sands',
  'Changi Airport - T1, T2, T3': 'Changi Airport Terminal 3',
  'Swissotel Merchant Court Hotel': 'Swissotel Merchant Court',
  'Carlton Hotel': 'Carlton Hotel Singapore',
  'Copthorne King\'s Hotel': 'Copthorne King\'s',
  'Robertson Walk': 'Robertson Walk',
  'Capital Square': 'Capital Square',
};

/**
 * Carparks in the LTA file whose building has closed, moved or is being
 * rebuilt (checked December 2026), or whose search hit is only a district.
 */
export const EXCLUDE = new Set([
  'Gallery Hotel', 'Jurong Bird Park', 'Golden Mile Complex', 'ComCentre (Exeter Rd)', 'Singapore Art Museum',
  'Sentosa (Beach and Imbiah car park)', 'Sentosa (Tanjong & Palawan car park)', 'Mount Faber (Jewel Box)',
  '798 Upper Bukit Timah Road', '27 West Coast Highway', 'Liang Court', 'Pearl\'s Centre', 'Tanglin Shopping Centre',
  'Bedok Point', 'Underwater World Singapore', 'PoMo (Fomerly Paradiz Centre)', 'Novotel Clarke Quay',
  'Jurong Theatre', 'Singapore Philatelic Museum', 'The Battle Box ( Park at Fort Canning',
]);

export interface GeocodeHit {
  lat: number;
  lng: number;
  /** What Nominatim matched, kept so a wrong match can be spotted. */
  label: string;
}
/** Saved answers: name → hit, or null when nothing in Singapore matched. */
export type GeocodeCache = Record<string, GeocodeHit | null>;

const titleCase = (s: string) =>
  s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\bBlk\b/g, 'Blk');

/** "Free Sun & PH 7am–10.30pm" from the HDB file's free_parking value. */
function freeText(v: string): string | null {
  if (!v || v === 'NO') return null;
  return 'Free ' + v.replace(/^SUN & PH FR /, 'Sun & PH ').replace(/^SUN & PH /, 'Sun & PH ').replace('-', '–').toLowerCase()
    .replace('sun & ph', 'Sun & PH');
}

/** One HDB carpark row as a Carpark, without distance. */
export function hdbCarpark(row: Record<string, string>): Omit<Carpark, 'walkMinutes'> | null {
  const x = Number(row.x_coord);
  const y = Number(row.y_coord);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x === 0) return null;
  if (row.short_term_parking === 'NO') return null; // season parking only
  const { lat, lng } = svy21ToLatLng(y, x);
  const central = CENTRAL_HDB.has(row.car_park_no);
  const headline = central ? '$1.20 per 30 min (Mon–Sat 7am–5pm)' : '$0.60 per 30 min';
  const details: string[] = [];
  if (central) details.push('Other times: $0.60 per 30 min');
  details.push(`Day cap (7am–10.30pm): ${central ? '$20' : '$12'}`);
  if (row.night_parking === 'YES') details.push('Night (10.30pm–7am): capped at $5');
  const free = freeText(row.free_parking);
  if (free) details.push(free);
  if (row.gantry_height && Number(row.gantry_height) > 0) details.push(`Height limit ${row.gantry_height} m`);
  if (row.short_term_parking && row.short_term_parking !== 'WHOLE DAY') {
    details.push(`Short-term parking: ${row.short_term_parking.toLowerCase()}`);
  }
  return {
    name: `${titleCase(row.address)} (HDB)`,
    kind: 'hdb',
    lat: round6(lat),
    lng: round6(lng),
    headline,
    details,
  };
}

const empty = (s: string | undefined) => !s || s.trim() === '' || s.trim() === '-';
function tidy(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .replace(/\bwkdays\b/gi, 'weekdays')
    .replace(/\bAft\b/g, 'After')
    .replace(/\bsub\.\s?/g, 'each extra ')
    .trim();
}

/** One LTA rates row as rate lines. */
export function buildingRates(row: Record<string, string>): { headline: string; details: string[] } {
  const wk = [row.weekdays_rate_1, row.weekdays_rate_2].filter((s) => !empty(s)).map(tidy);
  const details: string[] = [];
  if (wk.length) details.push(`Weekdays: ${wk.join('; ')}`);
  if (!empty(row.saturday_rate)) details.push(`Sat: ${tidy(row.saturday_rate)}`);
  if (!empty(row.sunday_publicholiday_rate)) details.push(`Sun & PH: ${tidy(row.sunday_publicholiday_rate)}`);
  return { headline: wk[0] ?? 'Rates not listed', details };
}

/** The LTA name, cleaned for search: no "(Car park at …)" notes or stray brackets. */
export function searchName(name: string): string {
  return name.replace(/\(.*?\)?$/, '').replace(/[()]/g, '').replace(/\s+/g, ' ').trim();
}

const STOP = new Set(['the', 'singapore', 'hotel', 'car', 'park', 'carpark', 'off', 'street', 'mall', 'centre', 'center', 'at', 'of', '&', 'and']);
const words = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w));

/** True when the hit's name shares most of the searched name's words, so it is not a random match. */
export function namesMatch(query: string, hitName: string): boolean {
  const q = words(query);
  if (q.length === 0) return false;
  const h = new Set(words(hitName));
  const shared = q.filter((w) => h.has(w)).length;
  return shared / q.length >= 0.6;
}

interface NominatimHit {
  lat: string;
  lon: string;
  name: string;
  display_name: string;
}

async function nominatim(q: string): Promise<NominatimHit[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=sg&limit=5&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status} for ${q}`);
  return (await res.json()) as NominatimHit[];
}

/** Looks up every name missing from the cache, one a second (Nominatim's usage policy). */
export async function geocodeAll(names: string[], cache: GeocodeCache, log = console.log): Promise<void> {
  for (const name of names) {
    if (name in cache) continue;
    const q = ALIASES[name] ?? searchName(name);
    const hits = await nominatim(q);
    await new Promise((r) => setTimeout(r, 1100));
    const hit = hits.find((h) => namesMatch(q, h.name || h.display_name.split(',')[0]));
    cache[name] = hit ? { lat: round6(Number(hit.lat)), lng: round6(Number(hit.lon)), label: hit.display_name } : null;
    log(`${hit ? 'found' : 'MISSING'}: ${name}${hit ? ` → ${hit.display_name}` : ''}`);
  }
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Picks the carparks for every station. */
export function buildParking(
  stations: StationsFile['stations'],
  hdb: Omit<Carpark, 'walkMinutes'>[],
  buildings: Omit<Carpark, 'walkMinutes'>[],
  generated: string,
): ParkingFile {
  const out: Record<string, Carpark[]> = {};
  for (const s of stations) {
    const near = (list: Omit<Carpark, 'walkMinutes'>[], radius: number) =>
      list
        .map((c) => ({ c, m: distanceMetres(s, c) }))
        .filter((x) => x.m <= radius)
        .sort((a, b) => a.m - b.m || a.c.name.localeCompare(b.c.name))
        .map(({ c, m }) => ({ ...c, walkMinutes: walkMinutes(m), m }));
    let h = near(hdb, HDB_RADIUS_M).slice(0, MAX_HDB);
    let b = near(buildings, BUILDING_RADIUS_M).slice(0, MAX_PER_STATION - Math.min(h.length, 1));
    if (h.length === 0 && b.length === 0) {
      h = near(hdb, FALLBACK_RADIUS_M).slice(0, 1);
      b = near(buildings, FALLBACK_RADIUS_M).slice(0, 2);
    }
    const picked = [...b, ...h]
      .sort((x, y) => x.m - y.m)
      .slice(0, MAX_PER_STATION);
    // Keep at least one HDB carpark when there is one: it is usually the cheapest.
    if (h.length && !picked.some((p) => p.kind === 'hdb')) picked[picked.length - 1] = h[0];
    out[s.id] = picked
      .sort((x, y) => x.m - y.m)
      .map(({ m: _m, ...c }) => ({
        name: c.name,
        kind: c.kind,
        walkMinutes: c.walkMinutes,
        lat: c.lat,
        lng: c.lng,
        headline: c.headline,
        details: c.details,
      }));
  }
  return { source: SOURCE, generated, stations: out };
}

/** One station per line, like the other data files, so diffs stay readable. */
export function formatParkingFile(f: ParkingFile): string {
  const lines = Object.entries(f.stations).map(([id, list]) => `${JSON.stringify(id)}:${JSON.stringify(list)}`);
  return `{"source":${JSON.stringify(f.source)},"generated":${JSON.stringify(f.generated)},"stations":{\n${lines.join(',\n')}\n}}\n`;
}

async function main(): Promise<void> {
  const stations = (JSON.parse(readFileSync(STATIONS_PATH, 'utf8')) as StationsFile).stations;
  const hdbRows = parseCsv(readFileSync(`${RAW_DIR}/HDBCarparkInformation.csv`, 'utf8'));
  const rateRows = parseCsv(readFileSync(`${RAW_DIR}/CarparkRates.csv`, 'utf8'));

  // The rates file lists a few carparks twice: keep the first.
  const seen = new Set<string>();
  const uniqueRates = rateRows.filter((r) => !seen.has(r.carpark) && seen.add(r.carpark));

  const cache: GeocodeCache = existsSync(GEOCODE_PATH) ? JSON.parse(readFileSync(GEOCODE_PATH, 'utf8')) : {};
  try {
    await geocodeAll(uniqueRates.map((r) => r.carpark).filter((n) => !EXCLUDE.has(n)), cache);
  } finally {
    const sorted = Object.fromEntries(Object.entries(cache).sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(GEOCODE_PATH, JSON.stringify(sorted, null, 1) + '\n');
  }

  const hdb = hdbRows.map(hdbCarpark).filter((c): c is Omit<Carpark, 'walkMinutes'> => c !== null);
  // Two LTA names can find the same building, e.g. a hotel under its old and
  // new name: keep the first.
  const placed = new Set<string>();
  const buildings = uniqueRates.flatMap((r) => {
    const hit = cache[r.carpark];
    if (!hit || EXCLUDE.has(r.carpark) || placed.has(hit.label)) return [];
    if (/tenants? only|season/i.test(r.weekdays_rate_1)) return [];
    placed.add(hit.label);
    return [{ name: r.carpark.trim(), kind: 'building' as const, lat: hit.lat, lng: hit.lng, ...buildingRates(r) }];
  });

  const file = buildParking(stations, hdb, buildings, new Date().toISOString().slice(0, 10));
  mkdirSync(dirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, formatParkingFile(file));
  const lists = Object.values(file.stations);
  console.log(`\nWrote ${OUT_PATH}`);
  console.log(
    `HDB carparks: ${hdb.length}. Building carparks placed: ${buildings.length} of ${uniqueRates.length}. ` +
      `Stations with parking: ${lists.filter((l) => l.length).length} of ${lists.length}.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
