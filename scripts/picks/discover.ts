// Finds well-rated places near the main meeting stations with the Google
// Places API, for a person to review and add to places.json.
//
// For each station in HUBS and each search in SEARCHES it asks Google for
// places within about 900 m, keeps those with at least MIN_RATING from
// MIN_REVIEWS reviews, and writes them, with a few review snippets (to see
// which dish people praise), to scripts/picks/candidates.json. Places that
// are already in places.json are left out. Answers are saved in
// data/raw/picks-discover/, so a second run makes no calls.
//
// Run with `GOOGLE_PLACES_API_KEY=... npx tsx scripts/picks/discover.ts`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StationsFile } from '../../src/lib/types.ts';
import { metres, sameName, walkMinutes, type SourceFile } from '../picks.ts';

const HUBS = [
  'raffles-place', 'tanjong-pagar', 'outram-park', 'chinatown', 'city-hall', 'bugis', 'dhoby-ghaut', 'orchard',
  'somerset', 'little-india', 'lavender', 'paya-lebar', 'serangoon', 'bishan', 'ang-mo-kio', 'novena', 'toa-payoh',
  'buona-vista', 'holland-village', 'clementi', 'jurong-east', 'tampines', 'bedok', 'harbourfront', 'tiong-bahru',
  'woodlands', 'punggol', 'sengkang', 'yishun', 'katong-park', 'marine-parade',
];
const SEARCHES: { q: string; cat: string; cuisine: string }[] = [
  { q: 'Japanese restaurant', cat: 'food', cuisine: 'Japanese' },
  { q: 'Italian restaurant', cat: 'food', cuisine: 'Italian' },
  { q: 'Korean restaurant', cat: 'food', cuisine: 'Korean' },
  { q: 'Malay food nasi lemak', cat: 'food', cuisine: 'Malay' },
  { q: 'hawker stall local food', cat: 'food', cuisine: 'Local' },
  { q: 'dessert', cat: 'dessert', cuisine: '' },
  { q: 'bubble tea', cat: 'drinks', cuisine: 'Bubble tea' },
  { q: 'specialty coffee', cat: 'drinks', cuisine: 'Coffee' },
  { q: 'bar', cat: 'bars', cuisine: '' },
];
const MIN_RATING = 4.3;
const MIN_REVIEWS = 300;
const RADIUS = 900;
const CACHE = 'data/raw/picks-discover';
const OUT = 'scripts/picks/candidates.json';

const key = process.env.GOOGLE_PLACES_API_KEY;
if (!key) throw new Error('Set GOOGLE_PLACES_API_KEY');
const stations = new Map((JSON.parse(readFileSync('public/data/stations.json', 'utf8')) as StationsFile).stations.map((s) => [s.id, s]));
const known = (JSON.parse(readFileSync('scripts/picks/places.json', 'utf8')) as SourceFile).places;

const out = new Map<string, Record<string, unknown>>();
for (const id of HUBS) {
  const st = stations.get(id);
  if (!st) continue;
  for (const s of SEARCHES) {
    const file = join(CACHE, `${id}--${s.q.replace(/\W+/g, '-')}.json`);
    let body: { places?: Record<string, any>[] };
    if (existsSync(file)) body = JSON.parse(readFileSync(file, 'utf8'));
    else {
      const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': key,
          'X-Goog-FieldMask':
            'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.businessStatus,places.googleMapsUri,places.priceLevel,places.primaryTypeDisplayName,places.reviews',
        },
        body: JSON.stringify({
          textQuery: `${s.q} near ${st.name} MRT`,
          regionCode: 'SG',
          maxResultCount: 20,
          minRating: MIN_RATING,
          locationBias: { circle: { center: { latitude: st.lat, longitude: st.lng }, radius: RADIUS } },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      body = (await res.json()) as typeof body;
      mkdirSync(CACHE, { recursive: true });
      writeFileSync(file, JSON.stringify(body));
    }
    for (const g of body.places ?? []) {
      const at = { lat: g.location.latitude, lng: g.location.longitude };
      const name: string = g.displayName?.text ?? '';
      if (g.businessStatus !== 'OPERATIONAL' || (g.rating ?? 0) < MIN_RATING || (g.userRatingCount ?? 0) < MIN_REVIEWS) continue;
      if (metres(st, at) > RADIUS) continue;
      if (known.some((k) => sameName(k.name, name) && metres(k, at) < 1500)) continue;
      const prev = out.get(g.id);
      if (prev) continue;
      out.set(g.id, {
        name,
        station: id,
        walk: walkMinutes(st, at),
        cat: s.cat,
        cuisine: s.cuisine,
        type: g.primaryTypeDisplayName?.text,
        rating: g.rating,
        reviews: g.userRatingCount,
        price: g.priceLevel,
        address: g.formattedAddress,
        lat: at.lat,
        lng: at.lng,
        maps: g.googleMapsUri,
        snippets: (g.reviews ?? []).map((r: any) => String(r.text?.text ?? '').slice(0, 300)),
      });
    }
  }
}
const list = [...out.values()].sort((a, b) => String(a.station).localeCompare(String(b.station)) || Number(b.reviews) - Number(a.reviews));
writeFileSync(OUT, JSON.stringify(list, null, 1));
console.log(`${list.length} candidates → ${OUT}`);
