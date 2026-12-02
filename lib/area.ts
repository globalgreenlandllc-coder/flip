/**
 * The clock of the first area flip is opened in (Seattle and Tacoma). The
 * moment something was read at is shown as that clock's day: shown as UTC's
 * it is tomorrow's date from four in the afternoon on. A date that is only a
 * date (the day a house sold) has no clock and is shown as written.
 */
import { stateOf, timeZoneOfState } from "./engine/states";

export const AREA_TIME_ZONE = "America/Los_Angeles";

/**
 * The clock of a house's own place (2026-12-01, all states), for the days shown about it ("Read Nov 30"): its state's
 * main time zone, by its state or its address's ZIP code. Seattle's where neither says, as before.
 */
export function houseTimeZone(where: { state?: string | null; place?: string | null }): string {
  return timeZoneOfState(where.state ?? stateOf(where.place));
}
