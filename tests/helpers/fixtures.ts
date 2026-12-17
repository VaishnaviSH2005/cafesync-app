import { randomBytes } from "node:crypto";
import { adminDb } from "@/server/db/client";

export interface TenantFixture {
  cafeId: string;
  userId: string;
  zoneId: string;
  tableId: string;
  categoryId: string;
  itemId: string;
  sessionId: string;
  orderId: string;
  orderItemId: string;
  billId: string;
  customerId: string;
}

const rand = () => randomBytes(4).toString("hex");

/** Create one complete cafe (with a live order and bill) directly through the platform client. */
export async function createTenant(label: string): Promise<TenantFixture> {
  const id = `${label}-${rand()}`;
  const cafe = await adminDb.cafe.create({
    data: { slug: `t-${id}`, name: `Test Cafe ${id}`, status: "APPROVED", phones: [], cuisines: [] },
  });
  const user = await adminDb.user.create({
    data: { cafeId: cafe.id, email: `owner-${id}@test.local`, name: `Owner ${id}`, passwordHash: "x", role: "OWNER" },
  });
  const zone = await adminDb.zone.create({ data: { cafeId: cafe.id, name: "Garden" } });
  const table = await adminDb.table.create({
    data: { cafeId: cafe.id, zoneId: zone.id, number: 1, token: randomBytes(16).toString("base64url") },
  });
  const category = await adminDb.menuCategory.create({ data: { cafeId: cafe.id, name: "Dosa" } });
  const item = await adminDb.menuItem.create({
    data: { cafeId: cafe.id, categoryId: category.id, name: `Benne Dose ${id}`, pricePaise: 8000, taxBps: 500 },
  });
  const customer = await adminDb.customer.create({ data: { cafeId: cafe.id, phone: `+9190000${rand().slice(0, 5)}` } });
  const session = await adminDb.tableSession.create({
    data: { cafeId: cafe.id, tableId: table.id, tokenHash: randomBytes(16).toString("hex") },
  });
  const order = await adminDb.order.create({
    data: {
      cafeId: cafe.id,
      sessionId: session.id,
      orderNo: 1,
      subtotalPaise: 8000,
      items: {
        create: [{ cafeId: cafe.id, menuItemId: item.id, nameSnapshot: item.name, unitPricePaise: 8000, taxBps: 500, quantity: 1, lineTotalPaise: 8000 }],
      },
    },
    include: { items: true },
  });
  const bill = await adminDb.bill.create({ data: { cafeId: cafe.id, sessionId: session.id, billNo: 1, subtotalPaise: 8000, totalPaise: 8400 } });

  return {
    cafeId: cafe.id,
    userId: user.id,
    zoneId: zone.id,
    tableId: table.id,
    categoryId: category.id,
    itemId: item.id,
    sessionId: session.id,
    orderId: order.id,
    orderItemId: order.items[0].id,
    billId: bill.id,
    customerId: customer.id,
  };
}

/** Delete a cafe; FK cascades remove everything it owns. */
export async function destroyTenant(cafeId: string) {
  await adminDb.cafe.delete({ where: { id: cafeId } }).catch(() => undefined);
}
