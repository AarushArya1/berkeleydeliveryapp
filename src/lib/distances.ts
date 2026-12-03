// Walking distance, in miles, from each store to each drop-off spot: the
// distance the runner carries the order, which sets part of the runner fee.
//
// Measured once by hand (Dec 2026) along real walking routes on OpenStreetMap
// footpaths and streets, door to door: store entrance to the building (or the
// middle of the area, for the apartment areas). Not looked up live. Adding a
// store or a spot? Add its column or row here too, or it falls back to 1 mi.
//
// Stores, by column:
//   Target       2187 Shattuck Ave
//   TJ's         Trader Joe's, 1885 University Ave
//   Walg         Walgreens, 2310 Telegraph Ave (between Bancroft & Durant)
//   Safew        Safeway, 1444 Shattuck Pl
//   BearM        Bear Market, Cafe 3, 2400 Durant Ave
//   CVS          2655 Telegraph Ave (at Dwight)
//   GBC          Golden Bear Cafe, Sproul Plaza
//   MLK          MLK Student Union, 2495 Bancroft Way (Ladle & Leaf, Monsoon Kitchens)
//   Gate         Gateway Cafe, Bakar Gateway Building, Hearst Ave & Arch St
const COLUMN: Record<string, number> = {
  "target-shattuck": 0,
  "trader-joes-shattuck": 1,
  "walgreens-telegraph": 2,
  "safeway-shattuck": 3,
  "bear-market-cafe3": 4,
  "cvs-telegraph": 5,
  "golden-bear-cafe": 6,
  "ladle-and-leaf": 7,
  "monsoon-kitchens": 7,
  "gateway-cafe": 8,
};

// Unit 1/2/3 are measured to the middle of each unit's block of halls
// (e.g. Unit 2 covers Towle, Wada, Cunningham, Ehrman...).
const WALK_MILES: Record<string, number[]> = {
                                 // Target TJ's  Walg Safew BearM  CVS   GBC   MLK  Gate
  "Unit 1":                     [ 0.9,  1.3,  0.3,  1.6,  0.3,  0.6,  0.4,  0.4,  0.8],
  "Unit 2":                     [ 1.0,  1.4,  0.4,  1.7,  0.4,  0.5,  0.5,  0.5,  0.9],
  "Unit 3":                     [ 0.6,  1.1,  0.1,  1.3,  0.1,  0.5,  0.2,  0.2,  0.6],
  "Blackwell Hall":             [ 0.5,  0.9,  0.2,  1.2,  0.1,  0.5,  0.2,  0.2,  0.5],
  "Martinez Commons":           [ 0.8,  1.3,  0.2,  1.5,  0.2,  0.4,  0.3,  0.3,  0.8],
  "Anchor House":               [ 0.3,  0.4,  0.6,  0.7,  0.6,  1.0,  0.5,  0.5,  0.2],
  "Foothill":                   [ 0.9,  1.1,  0.7,  1.1,  0.8,  1.1,  0.6,  0.6,  0.5],
  "Stern Hall":                 [ 0.9,  1.2,  0.7,  1.3,  0.8,  1.1,  0.6,  0.6,  0.6],
  "Bowles Hall":                [ 1.0,  1.3,  0.6,  1.4,  0.8,  1.1,  0.5,  0.6,  0.7],
  "Clark Kerr":                 [ 1.4,  1.8,  0.8,  2.1,  0.9,  0.7,  0.9,  0.9,  1.3],
  "Southside apartments":       [ 0.7,  1.2,  0.2,  1.4,  0.1,  0.5,  0.3,  0.3,  0.7],
  "Northside apartments":       [ 0.7,  0.9,  0.5,  0.9,  0.6,  1.0,  0.4,  0.5,  0.3],
  "Downtown apartments":        [ 0.1,  0.4,  0.6,  0.8,  0.7,  1.1,  0.6,  0.6,  0.5],
  "Elmwood / Clark Kerr area":  [ 1.5,  1.9,  0.9,  2.2,  0.9,  0.6,  1.0,  1.0,  1.5],
  "Sproul Plaza":               [ 0.6,  0.9,  0.1,  1.2,  0.2,  0.6,  0.1,  0.1,  0.5],
  "MLK Student Union":          [ 0.6,  1.0,  0.1,  1.2,  0.2,  0.6,  0.1,  0.1,  0.5],
  "Moffitt Library":            [ 0.6,  0.8,  0.4,  1.0,  0.5,  0.8,  0.3,  0.3,  0.3],
  "Doe Library":                [ 0.6,  0.8,  0.3,  1.1,  0.5,  0.8,  0.2,  0.3,  0.3],
  "Memorial Glade":             [ 0.6,  0.8,  0.4,  1.1,  0.5,  0.8,  0.3,  0.3,  0.3],
  "Crossroads":                 [ 0.9,  1.3,  0.3,  1.5,  0.2,  0.5,  0.3,  0.3,  0.8],
  "Cafe 3":                     [ 0.6,  1.0,  0.1,  1.3,  0.1,  0.5,  0.2,  0.2,  0.6],
};

/** Walking miles from the store to the drop-off spot, or null if the pair isn't in the table. */
export function walkingMiles(storeId: string, zone: string): number | null {
  const col = COLUMN[storeId];
  const row = WALK_MILES[zone];
  return col == null || !row ? null : row[col];
}
