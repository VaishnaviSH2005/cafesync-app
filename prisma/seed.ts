/**
 * Demo data: platform plans, a super admin and two live demo cafes with realistic
 * Davangere menus. Idempotent — safe to run repeatedly (existing rows are left alone).
 *
 *   npm run db:seed
 *   SEED_DEMO=false SEED_ADMIN_PASSWORD=… npm run db:seed    (production: plans + your admin only)
 *
 * Demo credentials (change in production!) are printed at the end.
 */
import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import type { Diet } from "@/generated/prisma/enums";
import { computeBill } from "@/lib/billing";
import { istDayRange, istParts } from "@/lib/reservation-rules";
import { hashPassword } from "@/server/auth/password";
import { adminDb as db, disconnectAll } from "@/server/db/client";
import { STAFF_PRESETS } from "@/server/auth/permissions";

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? "admin@cafeos.in";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? "Admin@12345";
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "Demo@12345";

const rs = (n: number) => Math.round(n * 100);
const token = () => randomBytes(16).toString("base64url");
const day = 86_400_000;

interface SeedItem {
  name: string;
  kn: string;
  price: number;
  diet?: Diet;
  desc?: string;
  tags?: string[];
  prep?: number;
  taxBps?: number;
  station?: string;
  variants?: Array<[name: string, price: number]>;
}
interface SeedCategory {
  name: string;
  kn: string;
  items: SeedItem[];
}

async function seedPlans() {
  const plans = [
    { code: "TRIAL", name: "Free trial", pricePaise: 0, intervalDays: 14, trialDays: 14, maxTables: 10, maxStaff: 3, maxMenuItems: 60, sortOrder: 0 },
    { code: "BASIC", name: "Basic", pricePaise: rs(999), intervalDays: 30, trialDays: 0, maxTables: 15, maxStaff: 5, maxMenuItems: 150, sortOrder: 1 },
    { code: "PRO", name: "Pro", pricePaise: rs(2499), intervalDays: 30, trialDays: 0, maxTables: 100, maxStaff: 30, maxMenuItems: 1000, sortOrder: 2,
      features: { whatsapp: true, aiMenuImport: true, multiBranch: true, happyHour: true } },
  ];
  for (const p of plans) {
    await db.plan.upsert({ where: { code: p.code }, update: {}, create: p });
  }
}

async function seedSuperAdmin() {
  await db.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: {},
    create: {
      email: ADMIN_EMAIL,
      name: "CafeOS Admin",
      phone: "+919000000000",
      passwordHash: await hashPassword(ADMIN_PASSWORD),
      role: "SUPER_ADMIN",
      permissions: [],
      phoneVerifiedAt: new Date(),
    },
  });
}

interface CafeSeed {
  slug: string;
  name: string;
  tagline: string;
  accentColor: string;
  cuisines: string[];
  locality: string;
  landmark: string;
  pincode: string;
  lat: number;
  lng: number;
  phone: string;
  ownerEmail: string;
  ownerName: string;
  ownerPhone: string;
  fssai: string;
  gstin?: string;
  serviceChargeBps: number;
  zones: Array<{ name: string; tables: number }>;
  menu: SeedCategory[];
}

async function seedCafe(c: CafeSeed) {
  if (await db.cafe.findUnique({ where: { slug: c.slug } })) {
    console.log(`• ${c.name}: already seeded, skipping`);
    return;
  }
  const trial = await db.plan.findUniqueOrThrow({ where: { code: "TRIAL" } });
  const pw = await hashPassword(DEMO_PASSWORD);

  const cafe = await db.cafe.create({
    data: {
      slug: c.slug,
      name: c.name,
      tagline: c.tagline,
      accentColor: c.accentColor,
      cuisines: c.cuisines,
      status: "APPROVED",
      approvedAt: new Date(),
      submittedAt: new Date(),
      city: "Davangere",
      pincode: c.pincode,
      locality: c.locality,
      landmark: c.landmark,
      latitude: c.lat,
      longitude: c.lng,
      phones: [c.phone],
      email: c.ownerEmail,
      fssai: c.fssai,
      gstin: c.gstin,
      services: ["DINE_IN", "TAKEAWAY"],
      gstInclusive: false,
      serviceChargeBps: c.serviceChargeBps,
      openingHours: Object.fromEntries(
        ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, { closed: false, open: "07:00", close: "22:30" }]),
      ),
      settings: { autoAcceptOrders: true, orderingEnabled: true, requirePhone: false, minOrderPaise: 0, reservations: { enabled: true, durationMin: 90, minLeadMin: 30, maxAdvanceDays: 14, autoConfirm: false, maxPerPhone: 3 } },
    },
  });

  await db.subscription.create({
    data: { cafeId: cafe.id, planId: trial.id, status: "TRIALING", expiresAt: new Date(Date.now() + 14 * day) },
  });

  await db.user.create({
    data: {
      cafeId: cafe.id, email: c.ownerEmail, name: c.ownerName, phone: c.ownerPhone,
      passwordHash: pw, role: "OWNER", permissions: [], phoneVerifiedAt: new Date(),
    },
  });
  for (const [preset, label] of [["CASHIER", "Counter"], ["KITCHEN", "Kitchen"]] as const) {
    await db.user.create({
      data: {
        cafeId: cafe.id,
        email: `${preset.toLowerCase()}@${c.slug}.demo`,
        name: `${label} (${c.name})`,
        passwordHash: pw,
        role: "STAFF",
        preset,
        permissions: STAFF_PRESETS[preset].permissions,
      },
    });
  }

  // Zones & tables
  let n = 1;
  for (const [zi, z] of c.zones.entries()) {
    const zone = await db.zone.create({ data: { cafeId: cafe.id, name: z.name, sortOrder: zi } });
    for (let i = 0; i < z.tables; i++, n++) {
      await db.table.create({
        data: { cafeId: cafe.id, zoneId: zone.id, number: n, token: token(), capacity: i % 3 === 0 ? 2 : 4 },
      });
    }
  }

  // Shared modifier groups
  const sugar = await db.modifierGroup.create({
    data: { cafeId: cafe.id, name: "Sugar", nameKn: "ಸಕ್ಕರೆ", minSelect: 0, maxSelect: 1,
      modifiers: { create: [
        { cafeId: cafe.id, name: "Less sugar", nameKn: "ಕಡಿಮೆ ಸಕ್ಕರೆ", sortOrder: 0 },
        { cafeId: cafe.id, name: "No sugar", nameKn: "ಸಕ್ಕರೆ ಬೇಡ", sortOrder: 1 },
      ] } },
  });
  const extras = await db.modifierGroup.create({
    data: { cafeId: cafe.id, name: "Extras", nameKn: "ಹೆಚ್ಚುವರಿ", minSelect: 0, maxSelect: 3,
      modifiers: { create: [
        { cafeId: cafe.id, name: "Extra butter", nameKn: "ಹೆಚ್ಚು ಬೆಣ್ಣೆ", pricePaise: rs(15), sortOrder: 0 },
        { cafeId: cafe.id, name: "Extra chutney", nameKn: "ಹೆಚ್ಚು ಚಟ್ನಿ", pricePaise: rs(10), sortOrder: 1 },
        { cafeId: cafe.id, name: "Cheese", nameKn: "ಚೀಸ್", pricePaise: rs(30), sortOrder: 2 },
      ] } },
  });

  // Menu
  for (const [ci, cat] of c.menu.entries()) {
    const category = await db.menuCategory.create({
      data: { cafeId: cafe.id, name: cat.name, nameKn: cat.kn, sortOrder: ci },
    });
    for (const [ii, it] of cat.items.entries()) {
      const item = await db.menuItem.create({
        data: {
          cafeId: cafe.id,
          categoryId: category.id,
          name: it.name,
          nameKn: it.kn,
          description: it.desc,
          diet: it.diet ?? "VEG",
          pricePaise: rs(it.price),
          taxBps: it.taxBps ?? 500,
          prepMinutes: it.prep ?? 10,
          tags: it.tags ?? [],
          station: it.station ?? "KITCHEN",
          sortOrder: ii,
          variants: it.variants
            ? { create: it.variants.map(([name, price], vi) => ({ cafeId: cafe.id, name, pricePaise: rs(price), isDefault: vi === 0, sortOrder: vi })) }
            : undefined,
        },
      });
      const isDrink = ["Beverages", "Coffee & Tea"].includes(cat.name);
      if (isDrink) await db.menuItemModifierGroup.create({ data: { cafeId: cafe.id, itemId: item.id, groupId: sugar.id } });
      if (/dose|dosa/i.test(it.name)) await db.menuItemModifierGroup.create({ data: { cafeId: cafe.id, itemId: item.id, groupId: extras.id } });
    }
  }

  await db.printerConfig.create({
    data: { cafeId: cafe.id, name: "Counter printer", kind: "THERMAL_80", connection: "BROWSER", purpose: "BILL", isDefault: true },
  });

  console.log(`✔ ${c.name}: ${n - 1} tables, ${c.menu.reduce((s, x) => s + x.items.length, 0)} items`);
}

const kaapiKatte: CafeSeed = {
  slug: "kaapi-katte",
  name: "Kaapi Katte",
  tagline: "Filter kaapi, benne dose & good company",
  accentColor: "#9B1B30",
  cuisines: ["South Indian", "Tiffin", "Beverages"],
  locality: "MCC B Block",
  landmark: "Near Kuvempu Circle",
  pincode: "577004",
  lat: 14.4644,
  lng: 75.9218,
  phone: "+918192000001",
  ownerEmail: "owner@kaapikatte.demo",
  ownerName: "Ravi Kumar",
  ownerPhone: "+919800000001",
  fssai: "11222333000111",
  gstin: "29ABCDE1234F1Z5",
  serviceChargeBps: 0,
  zones: [{ name: "Indoor", tables: 5 }, { name: "Garden", tables: 3 }],
  menu: [
    { name: "Tiffin", kn: "ಉಪಾಹಾರ", items: [
      { name: "Benne Dose", kn: "ಬೆಣ್ಣೆ ದೋಸೆ", price: 70, tags: ["bestseller"], desc: "Crisp, golden dose roasted in butter — a Davangere classic.", prep: 12 },
      { name: "Masala Dose", kn: "ಮಸಾಲೆ ದೋಸೆ", price: 60, tags: ["bestseller"], desc: "Potato palya folded into a crisp dose, with chutney and sambar." },
      { name: "Set Dose", kn: "ಸೆಟ್ ದೋಸೆ", price: 50, desc: "Three soft, spongy doses with saagu." },
      { name: "Idli Vada", kn: "ಇಡ್ಲಿ ವಡೆ", price: 45, desc: "Two idlis and one crisp medu vada." },
      { name: "Kharabath", kn: "ಖಾರಾಬಾತ್", price: 40, tags: ["spicy"] },
      { name: "Kesari Bath", kn: "ಕೇಸರಿ ಬಾತ್", price: 35, tags: ["chef_special"], desc: "Sweet semolina with saffron, ghee and cashew." },
      { name: "Neer Dose (3 pcs)", kn: "ನೀರ್ ದೋಸೆ", price: 55, desc: "Lacy rice crepes with coconut chutney." },
    ] },
    { name: "Snacks", kn: "ಸ್ನ್ಯಾಕ್ಸ್", items: [
      { name: "Mirchi Bajji", kn: "ಮೆಣಸಿನಕಾಯಿ ಬಜ್ಜಿ", price: 40, tags: ["bestseller", "spicy"], desc: "Green chilli fritters in besan batter, served hot.", prep: 8 },
      { name: "Onion Pakoda", kn: "ಈರುಳ್ಳಿ ಪಕೋಡ", price: 40, prep: 8 },
      { name: "Girmit", kn: "ಗಿರ್ಮಿಟ್", price: 35, tags: ["new"], desc: "Puffed-rice chaat, the north Karnataka way." },
    ] },
    { name: "Coffee & Tea", kn: "ಕಾಫಿ ಮತ್ತು ಚಹಾ", items: [
      { name: "Filter Coffee", kn: "ಫಿಲ್ಟರ್ ಕಾಫಿ", price: 25, tags: ["bestseller"], station: "BAR", prep: 4, variants: [["Regular", 25], ["Large", 40]] },
      { name: "Masala Chai", kn: "ಮಸಾಲಾ ಚಹಾ", price: 20, station: "BAR", prep: 4, variants: [["Regular", 20], ["Large", 35]] },
      { name: "Badam Milk", kn: "ಬಾದಾಮಿ ಹಾಲು", price: 45, station: "BAR", prep: 5 },
    ] },
    { name: "Beverages", kn: "ಪಾನೀಯಗಳು", items: [
      { name: "Buttermilk", kn: "ಮಜ್ಜಿಗೆ", price: 20, station: "BAR", prep: 2 },
      { name: "Fresh Lime Soda", kn: "ನಿಂಬೆ ಸೋಡಾ", price: 35, station: "BAR", prep: 3, taxBps: 1800 },
    ] },
  ],
};

const benneMane: CafeSeed = {
  slug: "benne-mane",
  name: "Benne Mane Restaurant",
  tagline: "Meals, biryani & Davangere benne dose since 1998",
  accentColor: "#7A1424",
  cuisines: ["North Karnataka", "South Indian", "Biryani"],
  locality: "PJ Extension",
  landmark: "Opp. Bapuji Dental College",
  pincode: "577002",
  lat: 14.4689,
  lng: 75.9242,
  phone: "+918192000002",
  ownerEmail: "owner@bennemane.demo",
  ownerName: "Shobha Patil",
  ownerPhone: "+919800000002",
  fssai: "11222333000222",
  serviceChargeBps: 500,
  zones: [{ name: "AC Hall", tables: 4 }, { name: "Family Section", tables: 2 }],
  menu: [
    { name: "Meals", kn: "ಊಟ", items: [
      { name: "Jolada Rotti Meals", kn: "ಜೋಳದ ರೊಟ್ಟಿ ಊಟ", price: 140, tags: ["bestseller", "chef_special"], desc: "Jowar rotti, ennegayi, palya, kosambari, curd and rice.", prep: 15 },
      { name: "Ragi Mudde & Saaru", kn: "ರಾಗಿ ಮುದ್ದೆ ಸಾರು", price: 110, desc: "Ragi balls with saaru, palya and chutney." },
      { name: "Karnataka Meals (Unlimited)", kn: "ಕರ್ನಾಟಕ ಊಟ", price: 160, prep: 12 },
    ] },
    { name: "Dosa & Tiffin", kn: "ದೋಸೆ", items: [
      { name: "Benne Dose", kn: "ಬೆಣ್ಣೆ ದೋಸೆ", price: 80, tags: ["bestseller"], prep: 12 },
      { name: "Akki Roti", kn: "ಅಕ್ಕಿ ರೊಟ್ಟಿ", price: 60, desc: "Rice-flour flatbread with dill and onion." },
      { name: "Masala Dose", kn: "ಮಸಾಲೆ ದೋಸೆ", price: 70 },
    ] },
    { name: "Biryani & Non-Veg", kn: "ಬಿರಿಯಾನಿ", items: [
      { name: "Chicken Biryani", kn: "ಚಿಕನ್ ಬಿರಿಯಾನಿ", price: 190, diet: "NON_VEG", tags: ["bestseller", "spicy"], prep: 18, variants: [["Half", 120], ["Full", 190]] },
      { name: "Mutton Biryani", kn: "ಮಟನ್ ಬಿರಿಯಾನಿ", price: 280, diet: "NON_VEG", prep: 20 },
      { name: "Egg Bhurji", kn: "ಮೊಟ್ಟೆ ಭುರ್ಜಿ", price: 90, diet: "EGG", prep: 8 },
      { name: "Veg Pulao", kn: "ವೆಜ್ ಪಲಾವ್", price: 120 },
    ] },
    { name: "Beverages", kn: "ಪಾನೀಯಗಳು", items: [
      { name: "Filter Coffee", kn: "ಫಿಲ್ಟರ್ ಕಾಫಿ", price: 25, station: "BAR", prep: 4 },
      { name: "Buttermilk", kn: "ಮಜ್ಜಿಗೆ", price: 25, station: "BAR", prep: 2 },
    ] },
  ],
};

/**
 * Idempotent upgrade for demo cafés created before the floor plan / reservations existed:
 * lays tables out on the plan, normalises opening hours and turns reservations on.
 */
async function enrichCafe(slug: string) {
  const cafe = await db.cafe.findUnique({ where: { slug }, include: { zones: { orderBy: { sortOrder: "asc" } } } });
  if (!cafe) return;

  const hours = (cafe.openingHours ?? {}) as Record<string, { closed?: boolean; open: string; close: string }>;
  const settings = (cafe.settings ?? {}) as Record<string, unknown>;
  await db.cafe.update({
    where: { id: cafe.id },
    data: {
      openingHours: Object.fromEntries(Object.entries(hours).map(([d, h]) => [d, { closed: h.closed ?? false, open: h.open, close: h.close }])),
      settings: { ...settings, reservations: settings.reservations ?? { enabled: true, durationMin: 90, minLeadMin: 30, maxAdvanceDays: 14, autoConfirm: false, maxPerPhone: 3 } },
    },
  });

  // Each zone is a block of rows; tables sit on a loose grid so it looks like a real room.
  let placed = 0;
  let rowOffset = 0;
  for (const z of cafe.zones) {
    const tables = await db.table.findMany({ where: { cafeId: cafe.id, zoneId: z.id, deletedAt: null }, orderBy: { number: "asc" } });
    const perRow = 4;
    for (const [i, t] of tables.entries()) {
      if (t.posX != null) continue;
      const row = Math.floor(i / perRow);
      const col = i % perRow;
      await db.table.update({
        where: { id: t.id },
        data: {
          posX: 16 + col * 22 + (row % 2) * 5,
          posY: 24 + (rowOffset + row) * 24,
          shape: t.capacity <= 2 ? "ROUND" : i % 4 === 3 ? "RECT" : "SQUARE",
        },
      });
      placed++;
    }
    rowOffset += Math.ceil(tables.length / perRow);
  }
  if (placed) console.log(`✔ ${cafe.name}: placed ${placed} tables on the floor plan`);
}

/** Two weeks of believable trading so reports, the heatmap and suggestions have something to show. */
async function demoHistory(slug: string) {
  const cafe = await db.cafe.findUnique({ where: { slug } });
  if (!cafe) return;

  const settings = (cafe.settings ?? {}) as Record<string, unknown> & { billing?: Record<string, unknown> };
  // "@example" is not a real UPI handle, so nobody can be paid by accident from the demo.
  if (!settings.billing) {
    await db.cafe.update({
      where: { id: cafe.id },
      data: { settings: { ...settings, billing: { upiId: `${slug.replace(/-/g, "")}.demo@example`, footerNote: "Thank you! Please visit again.", autoPrintBill: false, autoPrintKot: false, pointsPer100: 5 } } },
    });
  }
  if (!(await db.coupon.findFirst({ where: { cafeId: cafe.id, code: "WELCOME10" } }))) {
    await db.coupon.create({ data: { cafeId: cafe.id, code: "WELCOME10", type: "PERCENT", value: 1000, minOrderPaise: rs(100), maxDiscountPaise: rs(50) } });
  }
  if (await db.bill.count({ where: { cafeId: cafe.id, status: "PAID" } })) return;

  const [tables, items] = await Promise.all([
    db.table.findMany({ where: { cafeId: cafe.id, deletedAt: null } }),
    db.menuItem.findMany({ where: { cafeId: cafe.id, deletedAt: null }, include: { variants: { orderBy: { sortOrder: "asc" } } } }),
  ]);
  if (!tables.length || !items.length) return;

  // A fixed sequence, so every fresh install shows the same demo.
  let state = [...slug].reduce((n, c) => n + c.charCodeAt(0), 7);
  const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const coffee = items.find((i) => i.name === "Filter Coffee");

  const names = ["Anil", "Bhavya", "Chetan", "Deepa", "Girish", "Harini", "Kiran", "Lakshmi", "Manju", "Nandini", "Prakash", "Sahana"];
  const customers = [];
  for (const [i, name] of names.entries()) {
    const phone = `+9197000${slug === "kaapi-katte" ? "1" : "2"}${String(i).padStart(4, "0")}`;
    customers.push(await db.customer.upsert({ where: { cafeId_phone: { cafeId: cafe.id, phone } }, update: {}, create: { cafeId: cafe.id, phone, name } }));
  }
  const comments = ["Best benne dose in town!", "Quick service and hot coffee.", "Loved it, will come again.", "Tasty, but the wait was a bit long.", null, null];

  const counter = async (key: "order" | "bill") =>
    (await db.$queryRaw<{ value: number }[]>`INSERT INTO "Counter" ("cafeId", "key", "value") VALUES (${cafe.id}::uuid, ${key}, 1)
      ON CONFLICT ("cafeId", "key") DO UPDATE SET "value" = "Counter"."value" + 1 RETURNING "value"`)[0].value;

  let bills = 0;
  for (let back = 14; back >= 0; back--) {
    const date = istParts(new Date(Date.now() - back * day)).date;
    const midnight = istDayRange(date)!.from.getTime();
    const weekend = [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
    const visits = 6 + Math.floor(random() * 5) + (weekend ? 4 : 0);
    const arrivals = Array.from({ length: visits }, () => midnight + pick([8, 8, 9, 9, 9, 10, 11, 13, 13, 14, 16, 17, 17, 18, 19, 20]) * 3_600_000 + Math.floor(random() * 60) * 60_000).sort((a, b) => a - b);
    let lastPaid = 0; // bills are paid in the order guests arrived
    for (const arrival of arrivals) {
      const openedAt = new Date(arrival);
      const closedAt = new Date(Math.max(lastPaid + 60_000, arrival + (20 + Math.floor(random() * 35)) * 60_000));
      lastPaid = closedAt.getTime();
      if (closedAt.getTime() > Date.now()) continue;

      const chosen = new Map<string, { item: (typeof items)[number]; qty: number }>();
      for (let k = 0, n = 1 + Math.floor(random() * 3); k < n; k++) {
        const item = pick(items);
        chosen.set(item.id, { item, qty: 1 + (random() < 0.3 ? 1 : 0) });
      }
      if (coffee && random() < 0.55) chosen.set(coffee.id, { item: coffee, qty: 1 + (random() < 0.4 ? 1 : 0) });
      const lines = [...chosen.values()].map(({ item, qty }) => {
        const size = item.variants.find((x) => x.isDefault) ?? item.variants[0];
        const unit = size?.pricePaise ?? item.pricePaise;
        return {
          cafeId: cafe.id, menuItemId: item.id, variantId: size?.id, nameSnapshot: item.name, variantSnapshot: size?.name, diet: item.diet,
          unitPricePaise: unit, taxBps: item.taxBps, quantity: qty, lineTotalPaise: unit * qty, station: item.station, status: "SERVED" as const, createdAt: openedAt,
        };
      });

      const customer = random() < 0.35 ? pick(customers) : null;
      const totals = computeBill({ lines, gstInclusive: cafe.gstInclusive, serviceChargeBps: cafe.serviceChargeBps });
      const { taxBreakup, ...amounts } = totals;
      const session = await db.tableSession.create({
        data: {
          cafeId: cafe.id, tableId: pick(tables).id, tokenHash: createHash("sha256").update(token()).digest("hex"), status: "CLOSED",
          customerId: customer?.id, openedAt, closedAt, createdAt: openedAt,
        },
      });
      await db.order.create({
        data: {
          cafeId: cafe.id, sessionId: session.id, orderNo: await counter("order"), status: "SERVED", source: "CUSTOMER", customerId: customer?.id,
          subtotalPaise: totals.subtotalPaise, createdAt: openedAt, items: { create: lines },
        },
      });
      const roll = random();
      await db.bill.create({
        data: {
          cafeId: cafe.id, sessionId: session.id, billNo: await counter("bill"), status: "PAID", ...amounts, taxBreakup: taxBreakup as object[],
          paidPaise: totals.totalPaise, customerName: customer?.name, customerPhone: customer?.phone, paidAt: closedAt, createdAt: closedAt,
          payments: { create: { cafeId: cafe.id, mode: roll < 0.55 ? "UPI" : roll < 0.85 ? "CASH" : "CARD", status: "SUCCEEDED", amountPaise: totals.totalPaise, createdAt: closedAt } },
        },
      });
      bills++;
      if (customer) {
        await db.customer.update({ where: { id: customer.id }, data: { visits: { increment: 1 }, loyaltyPoints: { increment: Math.floor(totals.totalPaise / 10_000) * 5 }, lastVisitAt: closedAt } });
      }
      if (random() < 0.15) {
        await db.feedback.create({ data: { cafeId: cafe.id, sessionId: session.id, customerId: customer?.id, rating: pick([5, 5, 5, 4, 4, 3]), comment: pick(comments), createdAt: closedAt } });
      }
    }
  }
  console.log(`✔ ${cafe.name}: ${bills} demo bills over two weeks`);
}

/** The first demo café is on Pro so every feature can be tried; the second stays on the trial. */
async function demoPlan(slug: string) {
  const cafe = await db.cafe.findUnique({ where: { slug }, include: { subscriptions: { where: { status: { not: "CANCELLED" } }, include: { plan: true } } } });
  const pro = await db.plan.findUnique({ where: { code: "PRO" } });
  if (!cafe || !pro) return;
  // The paid UPI add-on is on here so it can be tried; the second demo café shows it locked.
  await db.cafe.update({ where: { id: cafe.id }, data: { featureFlags: { ...((cafe.featureFlags ?? {}) as object), upiPayments: true } } });
  if (cafe.subscriptions.some((x) => x.plan.code !== "TRIAL")) return;
  await db.subscription.updateMany({ where: { cafeId: cafe.id, status: { not: "CANCELLED" } }, data: { status: "CANCELLED", cancelledAt: new Date() } });
  await db.subscription.create({ data: { cafeId: cafe.id, planId: pro.id, status: "ACTIVE", expiresAt: new Date(Date.now() + 90 * day) } });
}

async function main() {
  if (process.env.SEED_DEMO === "false") {
    if (ADMIN_PASSWORD === "Admin@12345" || ADMIN_PASSWORD.length < 10) throw new Error("Set SEED_ADMIN_PASSWORD to your own password (10+ characters)");
    await seedPlans();
    await seedSuperAdmin();
    console.log(`✔ Plans and super admin ready: ${ADMIN_EMAIL}`);
    return;
  }
  await seedPlans();
  await seedSuperAdmin();
  await seedCafe(kaapiKatte);
  await seedCafe(benneMane);
  await enrichCafe(kaapiKatte.slug);
  await enrichCafe(benneMane.slug);
  await demoPlan(kaapiKatte.slug);
  await demoHistory(kaapiKatte.slug);
  await demoHistory(benneMane.slug);

  console.log("\n──────── Demo logins ────────");
  console.log(`Super admin : ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
  console.log(`Owner (1)   : ${kaapiKatte.ownerEmail} / ${DEMO_PASSWORD}`);
  console.log(`Owner (2)   : ${benneMane.ownerEmail} / ${DEMO_PASSWORD}`);
  console.log(`Cashier     : cashier@kaapi-katte.demo / ${DEMO_PASSWORD}`);
  console.log(`Kitchen     : kitchen@kaapi-katte.demo / ${DEMO_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(disconnectAll);
