import { toCsv } from "@/lib/csv";
import { istDayRange, istParts, todayIST } from "@/lib/reservation-rules";
import { db } from "@/server/db/client";
import { ApiError } from "@/server/http";

/** Sales reporting. Only PAID bills count as sales; voided ones are excluded. All days are Indian days. */

export interface Range { from: string; to: string }
export type Bucket = "day" | "week" | "month";

const DAY = 86_400_000;
export const addDays = (date: string, n: number) => istParts(new Date(istDayRange(date)!.from.getTime() + n * DAY)).date;

export function parseRange(from?: string | null, to?: string | null): Range {
  const end = to || todayIST();
  const start = from || addDays(end, -6);
  const a = istDayRange(start), b = istDayRange(end);
  if (!a || !b || a.from > b.from) throw ApiError.badRequest("Choose a valid date range");
  if (b.from.getTime() - a.from.getTime() > 366 * DAY) throw ApiError.badRequest("Choose at most one year");
  return { from: start, to: end };
}

const bucketOf = (date: string, by: Bucket) => {
  if (by === "month") return date.slice(0, 7);
  if (by === "day") return date;
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7)); // week beginning Monday
};

function top<T extends { paise: number }>(map: Map<string, T>) {
  return [...map.values()].sort((a, b) => b.paise - a.paise);
}

export async function salesReport(range: Range, by: Bucket = "day") {
  const from = istDayRange(range.from)!.from, to = istDayRange(range.to)!.to;
  const [bills, orders] = await Promise.all([
    db.bill.findMany({
      where: { status: "PAID", paidAt: { gte: from, lt: to } },
      include: {
        payments: { where: { status: "SUCCEEDED" }, select: { mode: true, amountPaise: true } },
        session: {
          select: {
            openedAt: true,
            closedAt: true,
            table: { select: { number: true, label: true } },
            orders: {
              where: { status: { notIn: ["CANCELLED", "PENDING_CONFIRMATION"] } },
              select: { items: { where: { status: { not: "CANCELLED" } }, select: { nameSnapshot: true, quantity: true, lineTotalPaise: true, menuItem: { select: { category: { select: { name: true } } } } } } },
            },
          },
        },
      },
      orderBy: { paidAt: "asc" },
    }),
    db.order.findMany({ where: { createdAt: { gte: from, lt: to }, status: { not: "CANCELLED" } }, select: { createdAt: true } }),
  ]);

  const periods = new Map<string, { period: string; bills: number; paise: number }>();
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) {
    const key = bucketOf(d, by);
    if (!periods.has(key)) periods.set(key, { period: key, bills: 0, paise: 0 });
  }
  const items = new Map<string, { name: string; qty: number; paise: number }>();
  const categories = new Map<string, { name: string; qty: number; paise: number }>();
  const modes = new Map<string, { name: string; count: number; paise: number }>();
  const tax = new Map<number, { rateBps: number; taxable: number; cgst: number; sgst: number }>();
  const tables = new Map<string, { name: string; visits: number; minutes: number; paise: number }>();
  const sum = { sales: 0, bills: bills.length, discount: 0, serviceCharge: 0, cgst: 0, sgst: 0, tips: 0 };

  const add = <K extends { qty: number; paise: number; name: string }>(m: Map<string, K>, name: string, qty: number, paise: number) => {
    const row = m.get(name) ?? ({ name, qty: 0, paise: 0 } as K);
    row.qty += qty;
    row.paise += paise;
    m.set(name, row);
  };

  for (const b of bills) {
    sum.sales += b.totalPaise;
    sum.discount += b.discountPaise;
    sum.serviceCharge += b.serviceChargePaise;
    sum.cgst += b.cgstPaise;
    sum.sgst += b.sgstPaise;
    sum.tips += b.tipPaise;

    const period = periods.get(bucketOf(istParts(b.paidAt!).date, by))!;
    period.bills++;
    period.paise += b.totalPaise;

    for (const p of b.payments) {
      const row = modes.get(p.mode) ?? { name: p.mode === "RAZORPAY" ? "ONLINE" : p.mode, count: 0, paise: 0 };
      row.count++;
      row.paise += p.amountPaise;
      modes.set(p.mode, row);
    }
    for (const t of b.taxBreakup as { rateBps: number; taxable: number; cgst: number; sgst: number }[]) {
      const row = tax.get(t.rateBps) ?? { rateBps: t.rateBps, taxable: 0, cgst: 0, sgst: 0 };
      row.taxable += t.taxable;
      row.cgst += t.cgst;
      row.sgst += t.sgst;
      tax.set(t.rateBps, row);
    }
    const name = b.session.table.label?.trim() || `Table ${b.session.table.number}`;
    const table = tables.get(name) ?? { name, visits: 0, minutes: 0, paise: 0 };
    table.visits++;
    table.paise += b.totalPaise;
    table.minutes += Math.max(0, Math.round(((b.session.closedAt ?? b.paidAt!).getTime() - b.session.openedAt.getTime()) / 60_000));
    tables.set(name, table);

    for (const o of b.session.orders) {
      for (const i of o.items) {
        add(items, i.nameSnapshot, i.quantity, i.lineTotalPaise);
        add(categories, i.menuItem?.category.name ?? "Removed items", i.quantity, i.lineTotalPaise);
      }
    }
  }

  // Weekday (Mon first) × hour, counting orders — "when are we busy?"
  const heat = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const order = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  for (const o of orders) {
    const p = istParts(o.createdAt);
    heat[order.indexOf(p.weekday)][Math.floor(p.minutes / 60)]++;
  }

  return {
    range,
    by,
    summary: { ...sum, average: bills.length ? Math.round(sum.sales / bills.length) : 0, orders: orders.length },
    periods: [...periods.values()],
    items: top(items),
    categories: top(categories),
    modes: top(modes),
    tax: [...tax.values()].sort((a, b) => a.rateBps - b.rateBps),
    tables: top(tables).map((t) => ({ ...t, minutes: Math.round(t.minutes / t.visits) })),
    heat,
  };
}

export type SalesReport = Awaited<ReturnType<typeof salesReport>>;

const rs = (p: number) => (p / 100).toFixed(2);
export const SECTIONS = ["sales", "items", "categories", "payments", "tax", "tables"] as const;
export type Section = (typeof SECTIONS)[number];

export function reportCsv(r: SalesReport, section: Section): string {
  switch (section) {
    case "sales": return toCsv(["Period", "Bills", "Sales (INR)"], r.periods.map((p) => [p.period, p.bills, rs(p.paise)]));
    case "items": return toCsv(["Item", "Quantity", "Amount (INR)"], r.items.map((i) => [i.name, i.qty, rs(i.paise)]));
    case "categories": return toCsv(["Category", "Quantity", "Amount (INR)"], r.categories.map((i) => [i.name, i.qty, rs(i.paise)]));
    case "payments": return toCsv(["Mode", "Payments", "Amount (INR)"], r.modes.map((m) => [m.name, m.count, rs(m.paise)]));
    case "tax": return toCsv(["GST rate %", "Taxable value", "CGST", "SGST"], r.tax.map((t) => [t.rateBps / 100, rs(t.taxable), rs(t.cgst), rs(t.sgst)]));
    case "tables": return toCsv(["Table", "Visits", "Avg minutes", "Sales (INR)"], r.tables.map((t) => [t.name, t.visits, t.minutes, rs(t.paise)]));
  }
}

/** Today at a glance for the home screen. */
export async function todaySnapshot() {
  const today = todayIST();
  const r = await salesReport({ from: today, to: today });
  const activeTables = await db.tableSession.count({ where: { status: { in: ["OPEN", "BILLING"] } } });
  const recent = await db.order.findMany({
    orderBy: { createdAt: "desc" }, take: 6,
    select: { id: true, orderNo: true, status: true, subtotalPaise: true, createdAt: true, session: { select: { table: { select: { number: true, label: true } } } } },
  });
  // Orders per hour today, for the little activity strip.
  const weekday = istParts(new Date()).weekday;
  const hours = r.heat[["mon", "tue", "wed", "thu", "fri", "sat", "sun"].indexOf(weekday)];
  return {
    salesPaise: r.summary.sales,
    bills: r.summary.bills,
    orders: r.summary.orders,
    averagePaise: r.summary.average,
    activeTables,
    topItems: r.items.slice(0, 5),
    hours,
    recent: recent.map((o) => ({
      id: o.id, orderNo: o.orderNo, status: o.status, paise: o.subtotalPaise, at: o.createdAt.toISOString(),
      table: o.session.table.label?.trim() || `Table ${o.session.table.number}`,
    })),
  };
}
