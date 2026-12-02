/**
 * The few figures the public methodology page (/methodology) states that the engine keeps as plain numbers inside a
 * function or a file the page should not load, written once here. Each is the code's own number: lib/public/method.test.mts
 * reads the line of code it comes from and fails when the two part, so the page cannot go on saying a rule the engine
 * no longer follows.
 *
 * Everything else the page states it reads from where the code keeps it (lib/engine/defaults.ts, prices.ts, money.ts).
 */
export const METHOD = {
  /** The most photos one analysis reads (lib/vision/analyze-photos.ts MAX_PHOTOS). */
  photos: 16,
  /** The parts of a house the photo reading says a need for (lib/vision/schema.ts CategoryNeedsSchema). */
  categories: 12,
  /** A MEDIUM-confidence resale value: at least this many comparable sales, their prices less than this far apart (lib/engine/arv.ts confidenceFor). */
  medium: { comps: 5, spread: 0.18 },
  /** The levels of a house's overall condition in the photo reading, distressed to renovated (lib/vision/schema.ts overallCondition). */
  conditions: 5,
  /**
   * The verdict's cases (three resale values by three renovation costs) and their far corner: the resale this much
   * lower, the work this much higher (lib/engine/deal.ts ARV_SHOCKS, REHAB_SHOCKS).
   */
  stress: { cases: 9, resale: 0.1, work: 0.2 },
  /** The least and the most a job estimated from the living area is sized at (lib/engine/prices.ts quantitiesFor). */
  sizing: { windowsMin: 6, windowsMax: 40, roofSquaresMin: 10, sidingSqftMin: 500 },
  /** A newest comparable sale older than this many months is said on the result (lib/engine/evaluate.ts STALE_AFTER_MONTHS). */
  staleMonths: 4,
  /** How many days an answer from the data provider is kept: a house's record, a search for sold homes (lib/data/house-data.ts). */
  kept: { record: 30, sales: 7 },
  /** The resale range: these weighted percentiles of the comparable sales (lib/engine/arv.ts). */
  range: { low: 0.2, high: 0.8 },
} as const;
