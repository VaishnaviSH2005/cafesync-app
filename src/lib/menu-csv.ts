import { parseCsv, toCsv } from "@/lib/csv";

/** The spreadsheet format for importing and exporting a whole menu. */
export const MENU_COLUMNS = ["Category", "Category (Kannada)", "Name", "Name (Kannada)", "Description", "Price", "Sizes", "Diet", "GST %", "Prep minutes", "Station", "Tags", "Available"] as const;

const TAGS = ["bestseller", "spicy", "new", "chef_special", "jain", "healthy"];
const GST = [0, 5, 12, 18, 28];

export interface MenuRow {
  category: string; categoryKn: string | null; name: string; nameKn: string | null; description: string | null; pricePaise: number;
  sizes: { name: string; pricePaise: number }[]; diet: "VEG" | "NON_VEG" | "EGG"; taxBps: number; prepMinutes: number; station: string | null;
  tags: string[]; isAvailable: boolean;
}

export interface ParsedRow { line: number; errors: string[]; row: MenuRow }

const money = (v: string) => {
  const clean = v.replace(/[₹,\s]/g, "");
  return /^\d+(\.\d{1,2})?$/.test(clean) && Number(clean) <= 10_000 ? Math.round(Number(clean) * 100) : null;
};

export function parseMenuCsv(text: string): { rows: ParsedRow[]; error: string | null } {
  const table = parseCsv(text);
  if (!table.length) return { rows: [], error: "The file is empty" };
  const header = table[0].map((h) => h.trim().toLowerCase());
  const missing = ["category", "name", "price"].filter((h) => !header.includes(h));
  if (missing.length) return { rows: [], error: `Missing column: ${missing.join(", ")}` };
  if (table.length > 501) return { rows: [], error: "Import at most 500 items at a time" };

  const seen = new Set<string>();
  const rows = table.slice(1).map((cells, index): ParsedRow => {
    const errors: string[] = [];
    const get = (column: (typeof MENU_COLUMNS)[number]) => (cells[header.indexOf(column.toLowerCase())] ?? "").trim().replace(/^'(?=[=+\-@])/, "");
    const limit = (value: string, max: number, label: string) => {
      if (value.length > max) errors.push(`${label} is longer than ${max} characters`);
      return value.slice(0, max);
    };

    const category = limit(get("Category"), 60, "Category");
    const name = limit(get("Name"), 80, "Name");
    if (!category) errors.push("Category is empty");
    if (!name) errors.push("Name is empty");
    const key = `${category}|${name}`.toLowerCase();
    if (category && name && seen.has(key)) errors.push("This dish appears twice in the file");
    seen.add(key);

    const sizes: MenuRow["sizes"] = [];
    for (const part of get("Sizes").split("|").map((s) => s.trim()).filter(Boolean)) {
      const [label, price] = part.split(":").map((s) => s.trim());
      const paise = price ? money(price) : null;
      if (!label || paise === null) errors.push(`Size "${part}" should look like Small:40`);
      else sizes.push({ name: label.slice(0, 40), pricePaise: paise });
    }
    if (sizes.length > 8) errors.push("At most 8 sizes");

    const price = money(get("Price"));
    if (price === null && !sizes.length) errors.push("Price must be a number, like 60 or 60.50");

    const dietText = get("Diet").toLowerCase().replace(/[\s_-]/g, "");
    const diet = dietText === "" || dietText === "veg" ? "VEG" : dietText === "nonveg" ? "NON_VEG" : dietText === "egg" ? "EGG" : null;
    if (!diet) errors.push("Diet must be Veg, Non-veg or Egg");

    const gstText = get("GST %").replace("%", "");
    const gst = gstText === "" ? 5 : Number(gstText);
    if (!GST.includes(gst)) errors.push("GST must be 0, 5, 12, 18 or 28");

    const prepText = get("Prep minutes");
    const prep = prepText === "" ? 10 : Number(prepText);
    if (!Number.isInteger(prep) || prep < 1 || prep > 180) errors.push("Prep minutes must be 1 to 180");

    const tags = get("Tags").split(/[|;]/).map((t) => t.trim().toLowerCase().replace(/[\s']+/g, "_").replace("chef_s_", "chef_")).filter(Boolean);
    const unknown = tags.filter((t) => !TAGS.includes(t));
    if (unknown.length) errors.push(`Unknown tag: ${unknown.join(", ")}`);

    return {
      line: index + 2,
      errors,
      row: {
        category, name,
        categoryKn: limit(get("Category (Kannada)"), 60, "Kannada category") || null,
        nameKn: limit(get("Name (Kannada)"), 80, "Kannada name") || null,
        description: limit(get("Description"), 300, "Description") || null,
        pricePaise: price ?? sizes[0]?.pricePaise ?? 0,
        sizes, diet: diet ?? "VEG", taxBps: (GST.includes(gst) ? gst : 5) * 100, prepMinutes: prep, station: limit(get("Station"), 30, "Station") || null,
        tags: tags.filter((t) => TAGS.includes(t)),
        isAvailable: !/^(no|false|0)$/i.test(get("Available")),
      },
    };
  });
  return { rows, error: rows.length ? null : "No items below the header row" };
}

export function menuCsv(rows: MenuRow[]): string {
  const rs = (p: number) => (p / 100).toString();
  return toCsv(
    [...MENU_COLUMNS],
    rows.map((r) => [
      r.category, r.categoryKn, r.name, r.nameKn, r.description, rs(r.pricePaise),
      r.sizes.map((s) => `${s.name}:${rs(s.pricePaise)}`).join("|"),
      r.diet === "VEG" ? "Veg" : r.diet === "EGG" ? "Egg" : "Non-veg",
      r.taxBps / 100, r.prepMinutes, r.station, r.tags.join("|"), r.isAvailable ? "yes" : "no",
    ]),
  );
}

/** New price after a bulk change, rounded to `roundTo` paise and never below zero. */
export function repriced(paise: number, change: { type: "PERCENT" | "FLAT"; value: number }, roundTo: number): number {
  const raw = change.type === "PERCENT" ? paise * (1 + change.value / 100) : paise + change.value * 100;
  return Math.min(1_000_000, Math.max(0, Math.round(raw / roundTo) * roundTo));
}
