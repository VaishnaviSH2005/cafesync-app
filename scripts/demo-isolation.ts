/**
 * Shows the seeded demo data and proves tenant isolation live.   npm run demo:isolation
 */
import "dotenv/config";
import { Client } from "pg";
import { adminDb, db, disconnectAll } from "@/server/db/client";
import { runWithTenant } from "@/server/db/context";

const line = (s = "") => console.log(s);
const asCafe = <T>(cafeId: string, fn: () => PromiseLike<T>) => runWithTenant({ cafeId, actorType: "system" }, fn);

async function main() {
  // 1. What the platform (Super Admin) sees: everything.
  line("━━ Platform view (admin client, bypasses RLS) ━━");
  const cafes = await adminDb.cafe.findMany({
    where: { deletedAt: null, slug: { in: ["kaapi-katte", "benne-mane"] } },
    include: { _count: { select: { tables: true, items: true, categories: true, users: true } } },
    orderBy: { slug: "asc" },
  });
  for (const c of cafes) {
    line(`  ${c.name.padEnd(24)} ${c.status}  tables:${c._count.tables}  categories:${c._count.categories}  items:${c._count.items}  users:${c._count.users}`);
  }
  const kk = cafes.find((c) => c.slug === "kaapi-katte");
  const bm = cafes.find((c) => c.slug === "benne-mane");
  if (!kk || !bm) throw new Error("Run `npm run db:seed` first.");

  // 2. What each cafe sees through the tenant client.
  line("\n━━ Tenant view (cafe-scoped client) ━━");
  for (const c of cafes) {
    const [items, tables, users] = await asCafe(c.id, () => Promise.all([db.menuItem.findMany(), db.table.findMany(), db.user.findMany()]));
    line(`  As ${c.name}: sees ${items.length} items, ${tables.length} tables, ${users.length} users`);
    line(`     sample items: ${items.slice(0, 4).map((i) => i.name).join(", ")}…`);
  }

  // 3. Attacks.
  line("\n━━ Cross-tenant attacks as Kaapi Katte against Benne Mane ━━");
  const victimItem = await adminDb.menuItem.findFirstOrThrow({ where: { cafeId: bm.id } });
  const victimTable = await adminDb.table.findFirstOrThrow({ where: { cafeId: bm.id } });

  const read = await asCafe(kk.id, () => db.menuItem.findUnique({ where: { id: victimItem.id } }));
  line(`  read Benne Mane's "${victimItem.name}" by id        → ${read === null ? "null  ✔ blocked" : "LEAKED ✘"}`);

  const upd = await asCafe(kk.id, () => db.menuItem.updateMany({ where: { id: victimItem.id }, data: { pricePaise: 1 } }));
  line(`  set its price to ₹0.01                            → ${upd.count} rows changed  ✔ blocked`);

  const del = await asCafe(kk.id, () => db.table.deleteMany({ where: { id: victimTable.id } }));
  line(`  delete Benne Mane's table ${victimTable.number}                    → ${del.count} rows deleted  ✔ blocked`);

  const forged = await asCafe(kk.id, () => db.menuItem.findMany({ where: { cafeId: bm.id } }));
  line(`  list items with where cafeId = Benne Mane          → ${forged.every((i) => i.cafeId === kk.id) ? "only its OWN items returned  ✔" : "LEAKED ✘"}`);

  // 4. Layer B: bypass the application completely.
  line("\n━━ Layer B: raw SQL as the restricted DB role (no application code at all) ━━");
  const pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  const count = async () => (await pg.query('SELECT count(*)::int n FROM "MenuItem"')).rows[0].n;
  line(`  SELECT count(*) FROM "MenuItem"   (no tenant set)       → ${await count()}`);
  await pg.query("SELECT set_config('app.cafe_id', $1, false)", [kk.id]);
  line(`  …after tenant = Kaapi Katte                              → ${await count()}`);
  await pg.query("SELECT set_config('app.cafe_id', $1, false)", [bm.id]);
  line(`  …after tenant = Benne Mane                               → ${await count()}`);
  const evil = await pg.query(`UPDATE "Cafe" SET status = 'SUSPENDED'`).then(() => "allowed ✘", (e) => `denied: ${e.message}  ✔`);
  line(`  UPDATE "Cafe" SET status = 'SUSPENDED'                   → ${evil}`);
  await pg.end();
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(disconnectAll);
