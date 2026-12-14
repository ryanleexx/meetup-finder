import { describe, expect, it } from 'vitest';
import { buildParking, buildingRates, hdbCarpark, namesMatch, searchName } from './parking.ts';

const hdbRow = {
  car_park_no: 'ACB',
  address: 'BLK 270/271 ALBERT CENTRE BASEMENT CAR PARK',
  x_coord: '30314.7936',
  y_coord: '31490.4942',
  short_term_parking: 'WHOLE DAY',
  free_parking: 'NO',
  night_parking: 'YES',
  gantry_height: '1.8',
};

describe('hdbCarpark', () => {
  it('uses the Central Area rate for central carparks', () => {
    const c = hdbCarpark(hdbRow)!;
    expect(c.headline).toBe('$1.20 per 30 min (Mon–Sat 7am–5pm)');
    expect(c.details).toContain('Night (10.30pm–7am): capped at $5');
    expect(c.lat).toBeCloseTo(1.301, 2);
    expect(c.lng).toBeCloseTo(103.856, 2);
  });
  it('uses the normal rate elsewhere and lists free parking', () => {
    const c = hdbCarpark({ ...hdbRow, car_park_no: 'ACM', free_parking: 'SUN & PH FR 7AM-10.30PM' })!;
    expect(c.headline).toBe('$0.60 per 30 min');
    expect(c.details).toContain('Free Sun & PH 7am–10.30pm');
  });
  it('skips season-only carparks', () => {
    expect(hdbCarpark({ ...hdbRow, short_term_parking: 'NO' })).toBeNull();
  });
});

describe('buildingRates', () => {
  it('joins the weekday rates and tidies abbreviations', () => {
    const r = buildingRates({
      weekdays_rate_1: '7am-5pm: $1 for 1st hr; $0.50 for sub. ½ hr',
      weekdays_rate_2: 'Aft 5pm: $2 per entry',
      saturday_rate: 'Same as wkdays',
      sunday_publicholiday_rate: '-',
    });
    expect(r.headline).toBe('7am-5pm: $1 for 1st hr; $0.50 for each extra ½ hr');
    expect(r.details).toEqual([
      'Weekdays: 7am-5pm: $1 for 1st hr; $0.50 for each extra ½ hr; After 5pm: $2 per entry',
      'Sat: Same as weekdays',
    ]);
  });
});

describe('names', () => {
  it('drops bracketed notes for search', () => {
    expect(searchName('Bukit Timah Plaza (Multi-Storey Car Park)')).toBe('Bukit Timah Plaza');
  });
  it('matches only when most words are shared', () => {
    expect(namesMatch('Eastpoint Mall', 'Eastpoint Shopping Mall')).toBe(true);
    expect(namesMatch('Gallery Hotel', 'Moni Gallery Hostel')).toBe(true); // why EXCLUDE exists
    expect(namesMatch('Causeway Point', 'Northpoint')).toBe(false);
  });
});

describe('buildParking', () => {
  const station = { id: 's', name: 'S', codes: [], lines: [], lat: 1.3, lng: 103.8, kind: 'MRT' as const };
  const at = (name: string, kind: 'hdb' | 'building', dLat: number) => ({
    name, kind, lat: 1.3 + dLat, lng: 103.8, headline: 'x', details: [],
  });
  it('keeps an HDB carpark even when buildings are nearer', () => {
    const buildings = [1, 2, 3, 4, 5].map((i) => at(`B${i}`, 'building', i * 0.0003));
    const hdb = [at('H', 'hdb', 0.003)];
    const out = buildParking([station], hdb, buildings, '2026-12-14').stations.s;
    expect(out).toHaveLength(5);
    expect(out.some((c) => c.kind === 'hdb')).toBe(true);
    expect(out.map((c) => c.walkMinutes)).toEqual([...out.map((c) => c.walkMinutes)].sort((a, b) => a - b));
  });
  it('falls back to farther carparks when none is close', () => {
    const out = buildParking([station], [at('H', 'hdb', 0.006)], [], '2026-12-14').stations.s;
    expect(out.map((c) => c.name)).toEqual(['H']);
  });
});
