// Carparks near each station, from public/data/parking.json. The file is
// fetched once, the first time anyone asks, and every later call shares it.

/** One carpark near a station. */
export interface Carpark {
  name: string;
  /** 'hdb' for an HDB public carpark, 'building' for a mall, hotel, office or attraction. */
  kind: 'hdb' | 'building';
  /** Walking minutes from the station: straight-line distance × 1.3 at 5 km/h, rounded up. */
  walkMinutes: number;
  lat: number;
  lng: number;
  /** The rate most people pay: weekday daytime, e.g. "$0.60 per 30 min". */
  headline: string;
  /** Fuller rate lines, e.g. ["Weekdays: …", "Sat: …", "Sun & PH: …"]. */
  details: string[];
}

/** public/data/parking.json. Every station id has an entry, empty when nothing is nearby. */
export interface ParkingFile {
  source: string;
  generated: string;
  stations: Record<string, Carpark[]>;
}

type Fetch = (url: string) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

export interface ParkingSource {
  /** Carparks near the station, nearest first. [] when it has none or is not in the file. */
  parkingFor(stationId: string): Promise<Carpark[]>;
}

/** A parking source that fetches `url` once. A failed fetch is not kept, so a later call tries again. */
export function createParkingSource(url: string, fetchFile: Fetch): ParkingSource {
  let loading: Promise<ParkingFile> | null = null;
  function load(): Promise<ParkingFile> {
    loading ??= fetchFile(url)
      .then((res) => {
        if (!res.ok) throw new Error(`Could not load parking (HTTP ${res.status})`);
        return res.json() as Promise<ParkingFile>;
      })
      .catch((err: unknown) => {
        loading = null;
        throw err;
      });
    return loading;
  }
  return {
    async parkingFor(stationId) {
      const list = (await load()).stations[stationId];
      return Array.isArray(list) ? list : [];
    },
  };
}

let source: ParkingSource | null = null;

/** Carparks near the station, from public/data/parking.json, which is fetched once. */
export function parkingFor(stationId: string): Promise<Carpark[]> {
  source ??= createParkingSource(`${import.meta.env.BASE_URL}data/parking.json`, (url) => fetch(url));
  return source.parkingFor(stationId);
}
