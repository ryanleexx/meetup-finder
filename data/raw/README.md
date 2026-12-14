# Raw data

These files are the inputs to the data scripts in `scripts/`. They are committed, so the files in `public/data/` can be rebuilt without downloading them again.

## LTA station files

Used by `npm run data:stations` (`scripts/stations.ts`) to write `public/data/stations.json`.

- Source: LTA DataMall, Static Datasets page, https://datamall.lta.gov.sg/content/datamall/en/static-data.html
- Downloaded: 2026-12-13, in a browser. Scripts get HTTP 403 from the download links.
- Files:
  - `TrainStation_Sep2026/`: the `TrainStation` dataset, dataset month September 2026. A shapefile (`RapidTransitSystemStation.shp` and its `.dbf`, `.prj`, `.shx` and other parts) with one polygon per station building. `STN_NAM` holds the station code, `LIN_NAM` a line label. Coordinates are in SVY21, Singapore's map grid, in metres. The script converts them to latitude and longitude.
  - `Train Station Codes and Chinese Names.xls`: one row per station code, with the English and Chinese names and the line. The script takes the English names from here.

### Licence and attribution

Contains information from LTA DataMall accessed on 13 December 2026 from https://datamall.lta.gov.sg, which is made available under the terms of the Singapore Open Data Licence version 1.0, https://data.gov.sg/open-data-licence.

## LTA GTFS train timetable

Used by `npm run data:network` (`scripts/network.ts`) to write the ride minutes in `public/data/network.json`.

- Source: LTA DataMall, GTFS Schedule (Train) API, https://datamall2.mytransport.sg/ltaodataservice/GTFSScheduleTrain. GTFS is the standard timetable format: a ZIP of CSV text files with every train's arrival and departure time at each station.
- Downloaded: 2026-12-13, with `npm run data:gtfs` (`scripts/gtfs.ts`). The API needs a free DataMall account key, `LTA_ACCOUNT_KEY` in `.env`. It answers with a short-lived download link, and the script saves the ZIP from that link.
- File: `gtfs-train.zip` (3.5 MB). Feed version 0.1, published by the Land Transport Authority.
- Valid: 2025-01-01 to 2026-12-31 (`feed_info.txt`). The services in `calendar.txt` run from 2026-01-01 to 2026-12-31.
- `npm run data:network` reads this file and never downloads it. Run `npm run data:gtfs` to replace it with a newer feed.

### Licence and attribution

Contains information from LTA DataMall accessed on 13 December 2026 from https://datamall.lta.gov.sg, which is made available under the terms of the Singapore Open Data Licence version 1.0, https://data.gov.sg/open-data-licence.

## OpenStreetMap

### Track shapes (`network` spec)

Used by `npm run data:network` (`scripts/network.ts`) to draw each station pair along the real tracks.

- Source: OpenStreetMap, queried through the Overpass API. The script tries https://overpass-api.de/api/interpreter first, then other public Overpass servers. Each saved file names the server that answered. The query (`OSM_QUERY` in `scripts/network/osm.ts`) asks for every way tagged `railway` = `subway`, `light_rail` or `monorail` in Singapore, with its points.
- Queried: 2026-12-13. OpenStreetMap data as of 2026-12-13T12:42:35Z (`osm3s.timestamp_osm_base` in the file).
- File: `osm-rail.json` (1.4 MB), the server's answer as it came. 1,684 ways.
- To fetch again, delete the file and run `npm run data:network`.

#### Licence and attribution

© OpenStreetMap contributors. The data is available under the Open Database Licence (ODbL) 1.0, https://www.openstreetmap.org/copyright. The site must show this credit wherever it draws the track shapes.

### Places to eat (`food` spec)

Used by `npm run data:food` (`scripts/food.ts`) to write `public/data/food.json`.

- Source: OpenStreetMap, queried through the Overpass API. The script tries https://overpass-api.de/api/interpreter first, then other public Overpass servers. Each saved file names the server that answered.
- Queried: 2026-12-13. Each saved file records the server and the exact time in its `fetched` field.
- Files: `food/<station-id>.json`, one per station. Each holds the station's own query, the server, the fetch time and the server's answer for that station. Most stations were asked 10 at a time in one request, and `batchSize` shows how many shared the request. The answer lists places to eat (`amenity` = `restaurant`, `cafe`, `fast_food`, `food_court` or `marketplace`, and buildings named "... Hawker Centre" or "... Food Centre") within 400 m of the station.
- To fetch a station again, delete its file and run `npm run data:food`. A file is also fetched again when the query in the script changes.

#### Licence and attribution

© OpenStreetMap contributors. The data is available under the Open Database Licence (ODbL) 1.0, https://www.openstreetmap.org/copyright. The site must show this credit wherever it shows the places.

## Parking (`parking` spec)

Used by `npm run data:parking` (`scripts/parking.ts`) to write `public/data/parking.json`.

- `parking/HDBCarparkInformation.csv`: HDB Carpark Information (HDB), data.gov.sg dataset d_23f946fa557947f93a8043bbef41dd09, downloaded 2026-12-14. Positions in SVY21.
- `parking/CarparkRates.csv`: Carpark Rates (LTA), data.gov.sg dataset d_9f6056bdb6b1dfba57f063593e4f34ae, downloaded 2026-12-14. The dataset was last updated June 2024, so some rates are out of date and some buildings have closed (see `EXCLUDE` in the script).
- `parking/geocode.json`: each LTA carpark name looked up once with OpenStreetMap Nominatim (https://nominatim.openstreetmap.org), one request a second. Delete an entry to look it up again.
- HDB rates ($0.60 / $1.20 per 30 min, caps) are from https://www.hdb.gov.sg/car-parks/shortterm-parking/electronic-parking, checked 2026-12-14.

### Licence and attribution

Contains information from HDB Carpark Information and Carpark Rates accessed on 14 December 2026 from data.gov.sg, made available under the Singapore Open Data Licence version 1.0. Building positions © OpenStreetMap contributors, ODbL 1.0.
