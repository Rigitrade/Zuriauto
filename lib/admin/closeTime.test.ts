import { describe, expect, it } from "vitest";
import { resolveCloseTime } from "./closeTime";

// Monday 14.12.2026, 09:30 in Zurich (CET, UTC+1).
const now = new Date("2026-12-14T08:30:00.000Z");
// Handed over Monday 07.12.2026, 10:00 in Zurich.
const startAt = new Date("2026-12-07T09:00:00.000Z");

describe("resolveCloseTime", () => {
  it("closes now when no time is sent", () => {
    expect(resolveCloseTime(undefined, startAt, now)).toEqual({ ok: true, at: now });
    expect(resolveCloseTime("", startAt, now)).toEqual({ ok: true, at: now });
    expect(resolveCloseTime(null, startAt, now)).toEqual({ ok: true, at: now });
  });

  it("closes at yesterday evening, read as Zurich time", () => {
    const result = resolveCloseTime("2026-12-13T19:45", startAt, now);
    expect(result).toEqual({ ok: true, at: new Date("2026-12-13T18:45:00.000Z") });
  });

  it("treats the current minute as now, not as the future", () => {
    // The form opens at 09:30:40 and shows 09:30; a few seconds later the
    // office clicks. That is now.
    const at = new Date("2026-12-14T08:30:40.000Z");
    expect(resolveCloseTime("2026-12-14T09:30", startAt, at)).toEqual({
      ok: true,
      at: new Date("2026-12-14T08:30:00.000Z"),
    });
    // A clock a minute ahead of the server is not refused, and closes now.
    expect(resolveCloseTime("2026-12-14T09:31", startAt, now)).toEqual({
      ok: true,
      at: now,
    });
  });

  it("refuses a time in the future", () => {
    expect(resolveCloseTime("2026-12-15T09:30", startAt, now)).toEqual({
      ok: false,
      code: "endInFuture",
    });
  });

  it("refuses a time before the handover", () => {
    expect(resolveCloseTime("2026-12-07T09:59", startAt, now)).toEqual({
      ok: false,
      code: "endBeforeStart",
    });
    // The handover minute itself is allowed.
    expect(resolveCloseTime("2026-12-07T10:00", startAt, now)).toEqual({
      ok: true,
      at: startAt,
    });
  });

  it("refuses anything that is not a date and time", () => {
    for (const value of ["13.12.2026 19:45", "2026-12-13", "2026-02-31T10:00", 42, {}]) {
      expect(resolveCloseTime(value, startAt, now)).toEqual({
        ok: false,
        code: "notADateTime",
      });
    }
  });
});
