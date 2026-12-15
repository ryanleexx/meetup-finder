import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createPickSource, cuisinesOf, filterPicks, ratingText } from './picks';
import type { PicksFile } from './types';

const FILE = JSON.parse(readFileSync(new URL('../../public/data/picks.json', import.meta.url), 'utf8')) as PicksFile;
const fakeFetch = (ok = true) => vi.fn(async (_url: string) => ({ ok, status: ok ? 200 : 404, json: async () => FILE }));

describe('picks.json', () => {
  it('every place has something to go on, a source and a Google Maps link', () => {
    for (const p of FILE.places) {
      // Places found on Google may have no clear dish yet, but then have a review quote.
      expect(p.try || p.why, p.name).not.toBe('');
      expect(FILE.sources[p.src], `${p.name} source`).toBeDefined();
      expect(p.maps).toMatch(/^https:\/\/(www\.google\.com\/maps|maps\.google\.com)/);
    }
  });
  it('walks are 1 to 10 minutes', () => {
    for (const near of Object.values(FILE.stations)) for (const [, w] of near) expect(w).toBeGreaterThanOrEqual(1), expect(w).toBeLessThanOrEqual(10);
  });
});

describe('createPickSource', () => {
  it('returns the places near a station with their walk and source, fetching once', async () => {
    const f = fakeFetch();
    const source = createPickSource('data/picks.json', f);
    const near = await source.picksFor('maxwell');
    expect(near.length).toBeGreaterThan(0);
    expect(near[0].source?.url).toMatch(/^https:/);
    await source.picksFor('bugis');
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('returns [] for a station with no picks, and retries after a failed load', async () => {
    expect(await createPickSource('x', fakeFetch()).picksFor('gul-circle')).toEqual([]);
    const bad = createPickSource('x', fakeFetch(false));
    await expect(bad.picksFor('maxwell')).rejects.toThrow('HTTP 404');
  });
});

describe('cuisinesOf and filterPicks', () => {
  it('puts the main cuisines first and filters by tab and cuisine', async () => {
    const near = await createPickSource('x', fakeFetch()).picksFor('tanjong-pagar');
    const food = filterPicks(near, 'food');
    const cuisines = cuisinesOf(food);
    expect(cuisines.indexOf('Japanese')).toBe(0);
    expect(filterPicks(near, 'food', 'Japanese').every((p) => p.place.cuisine === 'Japanese')).toBe(true);
    expect(filterPicks(near, 'bars').every((p) => p.place.cat === 'bars')).toBe(true);
    const western = filterPicks(near, 'western');
    expect(western.every((p) => p.place.cat === 'food' && p.place.cuisine === 'Western')).toBe(true);
    expect(western.length).toBe(food.filter((p) => p.place.cuisine === 'Western').length);
  });
});

describe('ratingText', () => {
  it('shows stars and a short review count', () => {
    const base = FILE.places[0];
    expect(ratingText({ ...base, rating: 4.46, reviews: 1234 })).toBe('★ 4.5 · 1.2k Google reviews');
    expect(ratingText({ ...base, rating: 4.4, reviews: 320 })).toBe('★ 4.4 · 320 Google reviews');
    expect(ratingText({ ...base, rating: undefined, reviews: undefined })).toBe('');
  });
});
