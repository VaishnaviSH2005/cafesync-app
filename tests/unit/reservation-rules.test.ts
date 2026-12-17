import { describe, expect, it } from "vitest";
import { availableReservationActions, checkSlot, DEFAULT_RESERVATION_SETTINGS as S, istDayRange, istParts, istToDate, reservationSettings } from "@/lib/reservation-rules";

const day = { closed: false, open: "08:00", close: "22:00" };
const hours = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, day]));
// "now" = Mon 7 Dec 2026, 10:00 IST
const now = istToDate("2026-12-07", "10:00")!;
const check = (date: string, time: string, o: Partial<{ hours: typeof hours; settings: typeof S }> = {}) =>
  checkSlot({ startsAt: istToDate(date, time)!, hours: o.hours ?? hours, settings: o.settings ?? S, now });

describe("IST conversion", () => {
  it("19:30 IST is 14:00 UTC", () => expect(istToDate("2026-12-07", "19:30")!.toISOString()).toBe("2026-12-07T14:00:00.000Z"));
  it("round-trips", () => expect(istParts(istToDate("2026-12-07", "00:15")!)).toMatchObject({ date: "2026-12-07", time: "00:15", weekday: "mon" }));
  it("crossing midnight UTC keeps the IST date", () => expect(istParts(new Date("2026-12-06T20:00:00Z"))).toMatchObject({ date: "2026-12-07", time: "01:30" }));
  it("rejects impossible input", () => {
    for (const [d, t] of [["2026-02-31", "10:00"], ["2026-13-01", "10:00"], ["2026-12-07", "24:00"], ["2026-12-07", "9:00"], ["x", "y"]]) expect(istToDate(d, t)).toBeNull();
  });
  it("a day is 24h", () => { const r = istDayRange("2026-12-07")!; expect(r.to.getTime() - r.from.getTime()).toBe(86_400_000); });
});

describe("slot validation", () => {
  it("accepts an ordinary evening slot", () => expect(check("2026-12-07", "19:30")).toBeNull());
  it("rejects the past, and anything inside the lead time", () => {
    expect(check("2026-12-07", "09:00")).toBe("past");
    expect(check("2026-12-07", "10:15")).toBe("too_soon");
    expect(check("2026-12-07", "10:30")).toBeNull();
  });
  it("rejects dates beyond the booking window", () => {
    expect(check("2026-12-21", "09:00")).toBeNull(); // inside 14 days of "now" (Mon 10:00)
    expect(check("2026-12-21", "10:15")).toBe("too_far");
    expect(check("2026-12-22", "12:00")).toBe("too_far");
  });
  it("must be on the quarter hour", () => expect(check("2026-12-07", "19:10")).toBe("off_grid"));
  it("respects opening hours, with 45 minutes to sit before close", () => {
    expect(check("2026-12-07", "07:45")).toBe("past"); // in the past relative to now; use tomorrow
    expect(check("2026-12-08", "07:45")).toBe("after_hours");
    expect(check("2026-12-08", "08:00")).toBeNull();
    expect(check("2026-12-08", "21:15")).toBeNull();
    expect(check("2026-12-08", "21:30")).toBe("after_hours");
  });
  it("closed days", () => expect(check("2026-12-08", "12:00", { hours: { ...hours, tue: { ...day, closed: true } } })).toBe("closed"));
  it("a café open past midnight accepts 00:30 after the previous day's service", () => {
    const late = { ...hours, mon: { closed: false, open: "18:00", close: "02:00" } };
    expect(check("2026-12-08", "00:30", { hours: late })).toBeNull(); // Tue 00:30 belongs to Monday's service
    expect(check("2026-12-08", "01:30", { hours: late })).toBe("after_hours");
  });
  it("online booking switched off", () => expect(check("2026-12-08", "12:00", { settings: { ...S, enabled: false } })).toBe("disabled"));
});

describe("settings & transitions", () => {
  it("clamps nonsense settings to safe values", () => {
    const s = reservationSettings({ reservations: { durationMin: 5, maxAdvanceDays: 9999, minLeadMin: -5, autoConfirm: "yes" } });
    expect(s).toMatchObject({ durationMin: 30, maxAdvanceDays: 90, minLeadMin: 0, autoConfirm: false });
    expect(reservationSettings(null)).toEqual(S);
  });
  it("actions per status", () => {
    expect(availableReservationActions("PENDING").sort()).toEqual(["cancel", "confirm", "decline"]);
    expect(availableReservationActions("CONFIRMED").sort()).toEqual(["cancel", "no_show", "seat"]);
    expect(availableReservationActions("SEATED")).toEqual(["complete"]);
    for (const s of ["DECLINED", "CANCELLED", "NO_SHOW", "COMPLETED"] as const) expect(availableReservationActions(s)).toEqual([]);
  });
});
