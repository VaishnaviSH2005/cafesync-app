import { describe, expect, it } from "vitest";
import { isOpenAt } from "@/lib/cafe-settings";
import { brandColor, luminance } from "@/lib/color";
import { parseCsv, toCsv } from "@/lib/csv";
import { translate } from "@/lib/i18n";
import { formatLine } from "@/lib/log";
import { menuCsv, parseMenuCsv, repriced, type MenuRow } from "@/lib/menu-csv";
import { pairings, suggest } from "@/lib/pairings";
import { limitProblem, planState } from "@/lib/plan-rules";

const DAY = 86_400_000;
const now = new Date("2026-12-07T12:00:00+05:30"); // a Monday

describe("subscription state", () => {
  const sub = (offsetDays: number, status: "TRIALING" | "ACTIVE" | "CANCELLED" = "ACTIVE") => ({ status, graceDays: 5, expiresAt: new Date(now.getTime() + offsetDays * DAY) });
  it("moves from active to grace to expired by date alone", () => {
    expect(planState(sub(10), now)).toEqual({ state: "active", daysLeft: 10 });
    expect(planState(sub(10, "TRIALING"), now).state).toBe("trialing");
    expect(planState(sub(-2), now)).toEqual({ state: "grace", daysLeft: 3 });
    expect(planState(sub(-6), now).state).toBe("expired");
    expect(planState(sub(10, "CANCELLED"), now).state).toBe("expired");
    expect(planState(null, now).state).toBe("none");
  });
  it("explains a limit only when it would be exceeded", () => {
    expect(limitProblem("tables", 9, 1, 10)).toBeNull();
    expect(limitProblem("tables", 10, 1, 10)).toMatch(/allows 10 tables/);
  });
});

describe("CSV", () => {
  it("round-trips commas, quotes, new lines and Kannada", () => {
    const text = toCsv(["a", "b"], [['say "hi", twice', "ಬೆಣ್ಣೆ\nದೋಸೆ"]]);
    expect(parseCsv(text)).toEqual([["a", "b"], ['say "hi", twice', "ಬೆಣ್ಣೆ\nದೋಸೆ"]]);
  });
  it("stops spreadsheet formulas but leaves numbers alone", () => {
    expect(parseCsv(toCsv(["x", "y"], [["=1+1", -5]]))[1]).toEqual(["'=1+1", "-5"]);
  });
});

describe("menu spreadsheet", () => {
  const row: MenuRow = {
    category: "Coffee", categoryKn: "ಕಾಫಿ", name: "Filter Coffee", nameKn: null, description: "Strong, hot", pricePaise: 2500,
    sizes: [{ name: "Small", pricePaise: 2500 }, { name: "Large", pricePaise: 4000 }], diet: "VEG", taxBps: 500, prepMinutes: 4, station: "BAR", tags: ["bestseller"], isAvailable: false,
  };
  it("reads back exactly what it writes", () => {
    const { rows, error } = parseMenuCsv(menuCsv([row]));
    expect(error).toBeNull();
    expect(rows[0].errors).toEqual([]);
    expect(rows[0].row).toEqual(row);
  });
  it("reports every problem with its line number", () => {
    const { rows } = parseMenuCsv("Category,Name,Price,Diet,GST %\nSnacks,Bajji,abc,fish,7\nSnacks,Bajji,40,Veg,5");
    expect(rows[0].line).toBe(2);
    expect(rows[0].errors.join(" ")).toMatch(/Price.*Diet.*GST/);
    expect(rows[1].errors).toEqual(["This dish appears twice in the file"]);
  });
  it("rejects a file without the needed columns", () => {
    expect(parseMenuCsv("Dish,Cost\nA,1").error).toMatch(/category, name, price/);
    expect(parseMenuCsv("").error).toMatch(/empty/);
  });
  it("reprices with rounding and never goes below zero", () => {
    expect(repriced(6000, { type: "PERCENT", value: 10 }, 500)).toBe(6500);
    expect(repriced(2500, { type: "FLAT", value: 5 }, 100)).toBe(3000);
    expect(repriced(2000, { type: "FLAT", value: -50 }, 100)).toBe(0);
  });
});

describe("goes well with", () => {
  const lines = [["1", "dosa"], ["1", "coffee"], ["2", "dosa"], ["2", "coffee"], ["3", "dosa"], ["3", "vada"]].map(([group, itemId]) => ({ group, itemId }));
  it("needs a pair to be seen more than once", () => {
    expect(pairings(lines)).toEqual({ dosa: ["coffee"], coffee: ["dosa"] });
  });
  it("never suggests what is already in the cart", () => {
    expect(suggest(pairings(lines), ["dosa"])).toEqual(["coffee"]);
    expect(suggest(pairings(lines), ["dosa", "coffee"])).toEqual([]);
  });
});

describe("café accent colour", () => {
  it("darkens pale colours until white text is readable", () => {
    for (const hex of ["#ffee00", "#88ccff", "#ffffff"]) expect(1.05 / (luminance(brandColor(hex)) + 0.05)).toBeGreaterThanOrEqual(4.5);
    expect(brandColor("#9B1B30")).toBe("#9b1b30");
    expect(brandColor("red; }")).toBe("#9b1b30");
  });
});

describe("translation", () => {
  it("fills variables in either language and falls back to English", () => {
    expect(translate("en", "Table {n}", { n: 4 })).toBe("Table 4");
    expect(translate("kn", "Table {n}", { n: 4 })).toBe("ಟೇಬಲ್ 4");
    expect(translate("kn", "Not translated yet")).toBe("Not translated yet");
  });
});

describe("opening hours", () => {
  const week = (open: string, close: string, closed = false) => Object.fromEntries(["sun", "mon", "tue", "wed", "thu", "fri", "sat"].map((d) => [d, { open, close, closed }]));
  const at = (time: string) => new Date(`2026-12-07T${time}:00+05:30`);
  it("handles ordinary and past-midnight hours in IST", () => {
    expect(isOpenAt(week("08:00", "22:00"), at("12:00"))).toBe(true);
    expect(isOpenAt(week("08:00", "22:00"), at("22:00"))).toBe(false);
    expect(isOpenAt(week("18:00", "02:00"), at("01:00"))).toBe(true);
    expect(isOpenAt(week("18:00", "02:00"), at("12:00"))).toBe(false);
    expect(isOpenAt(week("08:00", "22:00", true), at("12:00"))).toBe(false);
  });
});

describe("structured logs", () => {
  it("writes one JSON line and hides secrets", () => {
    const line = JSON.parse(formatLine("error", "x", { path: "/a", password: "p", authToken: "t" }, new Error("boom")));
    expect(line).toMatchObject({ level: "error", event: "x", path: "/a", password: "[hidden]", authToken: "[hidden]", error: { message: "boom" } });
  });
});
