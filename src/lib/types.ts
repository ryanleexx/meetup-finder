// Shared data shapes. The data scripts write these files and the app reads
// them, so both sides import from here.

/** Lines in the network. Branch codes belong to their parent line: CG to EWL, CE to CCL. */
export type LineId = 'NSL' | 'EWL' | 'NEL' | 'CCL' | 'DTL' | 'TEL' | 'BPLRT' | 'SKLRT' | 'PGLRT';

export interface LineInfo {
  id: LineId;
  name: string;
  /** Official line colour. */
  color: string;
}

export const LINES: Record<LineId, LineInfo> = {
  NSL: { id: 'NSL', name: 'North-South Line', color: '#D42E12' },
  EWL: { id: 'EWL', name: 'East-West Line', color: '#009645' },
  NEL: { id: 'NEL', name: 'North East Line', color: '#9900AA' },
  CCL: { id: 'CCL', name: 'Circle Line', color: '#FA9E0D' },
  DTL: { id: 'DTL', name: 'Downtown Line', color: '#005EC4' },
  TEL: { id: 'TEL', name: 'Thomson-East Coast Line', color: '#9D5B25' },
  BPLRT: { id: 'BPLRT', name: 'Bukit Panjang LRT', color: '#748477' },
  SKLRT: { id: 'SKLRT', name: 'Sengkang LRT', color: '#748477' },
  PGLRT: { id: 'PGLRT', name: 'Punggol LRT', color: '#748477' },
};

/** One entry in public/data/stations.json. */
export interface Station {
  /** Stable id: the English name as a slug, e.g. "dhoby-ghaut". */
  id: string;
  /** English name from LTA, e.g. "Dhoby Ghaut". */
  name: string;
  /** All station codes, sorted, e.g. ["CC1", "NE6", "NS24"]. */
  codes: string[];
  /** Lines that stop here. */
  lines: LineId[];
  lat: number;
  lng: number;
  kind: 'MRT' | 'LRT';
}

/** public/data/stations.json */
export interface StationsFile {
  source: string;
  generated: string;
  stations: Station[];
}

/** One ride between two neighbouring stations on one line. Edges are two-way. */
export interface NetworkEdge {
  /** Station ids. */
  a: string;
  b: string;
  line: LineId;
  /**
   * The train service that runs this edge, e.g. "EWL" or "EWL-CG". Two edges
   * share a service when timetable trips ride through from one to the other.
   * A change of service costs transferMinutes, even on the same line, e.g.
   * Simei to Expo changes at Tanah Merah.
   */
  service: string;
  /** Ride minutes, rounded to 0.1. */
  minutes: number;
  /** Where the minutes came from. */
  source: 'gtfs' | 'estimate';
  /** Track shape from a to b as [lat, lng] points. */
  shape: [number, number][];
  /** 'osm' for a real track shape, 'straight' for the fallback. */
  shapeSource: 'osm' | 'straight';
}

/** public/data/network.json */
export interface NetworkFile {
  generated: string;
  /** Minutes added for each change of line. */
  transferMinutes: number;
  edges: NetworkEdge[];
}

/** A weighted directed graph for shortestPath. Node ids are strings. */
export interface GraphEdge {
  to: string;
  minutes: number;
  /** Optional label, e.g. the line for a ride or 'transfer' for a change. */
  line?: string;
}
export type Graph = Map<string, GraphEdge[]>;

/** Kinds of places to eat, in the order the app ranks them. */
export type FoodKind = 'hawker centre' | 'food court' | 'kopitiam' | 'restaurant' | 'cafe' | 'fast food';

/** One place to eat near a station. */
export interface FoodPlace {
  name: string;
  kind: FoodKind;
  /** Walking minutes from the station: straight-line distance × 1.3 at 5 km/h, rounded up. */
  walkMinutes: number;
  lat: number;
  lng: number;
}

/** public/data/food.json. Every station id has an entry, empty when nothing is nearby. */
export interface FoodFile {
  source: string;
  generated: string;
  stations: Record<string, FoodPlace[]>;
}

/** Tabs of hand-picked places. */
export type PickCategory = 'food' | 'fancy' | 'dessert' | 'drinks' | 'bars';

/** One hand-picked place, in public/data/picks.json. */
export interface Pick {
  name: string;
  cat: PickCategory;
  /** E.g. "Japanese", "Local", "Malay". The Food tab filters on it. */
  cuisine: string;
  /** E.g. "Hawker", "Restaurant", "Bar". */
  kind: string;
  /** The dish or drink to order. */
  try: string;
  /** One line on why it is worth the trip. */
  why: string;
  /** Short address, e.g. "Maxwell Food Centre #01-10". */
  where: string;
  /** "$" to "$$$$". */
  price: string;
  /** Estimated spend per person, e.g. "$5–8". */
  cost: string;
  /** Key into PicksFile.sources. */
  src: string;
  /** Google rating and number of reviews, when checked against Google Places. */
  rating?: number;
  reviews?: number;
  /** Link to the place on Google Maps. */
  maps: string;
  /** Opening hours from Google, Monday first, e.g. "11:30 am to 10 pm" or "Closed". */
  hours?: string[];
}

/** public/data/picks.json */
export interface PicksFile {
  generated: string;
  /** Date the Google ratings were read, or '' when they were not. */
  googleChecked: string;
  sources: Record<string, { name: string; url: string }>;
  places: Pick[];
  /** For each station with picks: [index into places, walking minutes], nearest first. */
  stations: Record<string, [number, number][]>;
}
