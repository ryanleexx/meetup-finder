import { describe, expect, it } from 'vitest';
import { buildPicks, judge, sameName, walkMinutes, type SourcePlace } from './picks';

const place = (over: Partial<SourcePlace> = {}): SourcePlace => ({
  name: 'Tian Tian Hainanese Chicken Rice', cat: 'food', cuisine: 'Local', kind: 'Hawker', try: 'Chicken rice',
  why: 'x', where: 'Maxwell Food Centre', price: '$', cost: '$5–8', src: 'eb-x', lat: 1.28035, lng: 103.84474, ...over,
});

describe('picks build', () => {
  it('matches Google names loosely', () => {
    expect(sameName('Tian Tian Hainanese Chicken Rice', 'Tian Tian Hainanese Chicken Rice (Maxwell)')).toBe(true);
    expect(sameName('Tian Tian Hainanese Chicken Rice', 'Maxwell Food Centre')).toBe(false);
  });
  it('drops closed, poorly rated and little-reviewed places, but keeps unmatched Michelin ones', () => {
    const g = { name: 'x', lat: 1.28, lng: 103.84, rating: 4.5, reviews: 900, status: 'OPERATIONAL' };
    expect(judge(place(), g)).toBe('kept');
    expect(judge(place(), { ...g, status: 'CLOSED_PERMANENTLY' })).toBe('closed');
    expect(judge(place(), { ...g, rating: 3.9 })).toBe('low rating');
    expect(judge(place(), { ...g, reviews: 20 })).toBe('few reviews');
    expect(judge(place(), null)).toBe('not on Google');
    expect(judge(place({ src: 'bib' }), null)).toBe('kept');
  });
  it('lists a place for each station within 10 minutes walk', () => {
    const stations = [
      { id: 'near', name: 'Near', codes: [], lines: [], lat: 1.2806, lng: 103.8439, kind: 'MRT' as const },
      { id: 'far', name: 'Far', codes: [], lines: [], lat: 1.35, lng: 103.94, kind: 'MRT' as const },
    ];
    const { file } = buildPicks({ sources: {}, places: [place()] }, stations, null, '2026-12-14');
    expect(file.stations.near).toEqual([[0, walkMinutes(stations[0], place())]]);
    expect(file.stations.far).toBeUndefined();
    expect(file.places[0].maps).toMatch(/^https:\/\/www\.google\.com\/maps\/search\//);
  });
});

describe('typicalSpend', () => {
  it('takes the middle of a range, or the floor of an open one', async () => {
    const { typicalSpend, MAX_SPEND } = await import('./picks');
    expect(typicalSpend('$20–30')).toBe(25);
    expect(typicalSpend('$100+')).toBe(100);
    expect(typicalSpend(undefined)).toBeNull();
    expect(typicalSpend('$40–80')! <= MAX_SPEND).toBe(true);
    expect(typicalSpend('$60–100')! > MAX_SPEND).toBe(true);
    expect(typicalSpend('$50–80')! > MAX_SPEND).toBe(true);
  });
});
