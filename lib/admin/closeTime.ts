/**
 * When a rental closed by hand in /admin actually ended.
 *
 * The office does not always close a rental the moment the car comes back: a
 * car returned on Sunday evening is closed on Monday morning (owner, 14.12.2026).
 * Closing at the click would bill the renter for a week that began after the
 * car was already in the yard, so the close takes the time the office types.
 * Left untouched, the box holds the current time and nothing changes.
 *
 * Client-safe and pure, so the form and the route use the same rule. The route
 * enforces it.
 */

import { zurichInstant } from "@/lib/admin/rentalPeriod";

/**
 * Slack for a clock that runs a little ahead of the server, and for the minute
 * the form opened in. Without it, "now" typed into the box could be refused as
 * the future.
 */
export const CLOSE_CLOCK_SKEW_MS = 5 * 60 * 1000;

export type CloseTime =
  | { ok: true; at: Date }
  | { ok: false; code: "notADateTime" | "endInFuture" | "endBeforeStart" };

/**
 * The instant to close at.
 *
 * `value` is the Zurich wall clock the office typed (`YYYY-MM-DDTHH:mm`), or
 * nothing, which means now: the call the return review still makes, and any
 * older client.
 */
export function resolveCloseTime(
  value: unknown,
  startAt: Date,
  now: Date
): CloseTime {
  if (value === undefined || value === null || value === "") {
    return { ok: true, at: now };
  }
  if (typeof value !== "string") return { ok: false, code: "notADateTime" };

  const at = zurichInstant(value);
  if (!at) return { ok: false, code: "notADateTime" };

  // A rental cannot end before tomorrow has happened. The future is a typo,
  // most often in the day.
  if (at.getTime() > now.getTime() + CLOSE_CLOCK_SKEW_MS) {
    return { ok: false, code: "endInFuture" };
  }

  // Compared to the minute: the box holds minutes, and a car handed over
  // and closed in the same minute is still a real case.
  const startMinute = Math.floor(startAt.getTime() / 60_000) * 60_000;
  if (at.getTime() < startMinute) return { ok: false, code: "endBeforeStart" };

  // A time typed for the current minute is "now", not a back-dated close.
  return { ok: true, at: at.getTime() > now.getTime() ? now : at };
}
