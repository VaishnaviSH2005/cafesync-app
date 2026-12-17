import { todayIST } from "@/lib/reservation-rules";
import { withAuth } from "@/server/auth/guard";
import { listBills } from "@/server/owner/billing";

export const GET = withAuth({ permission: "billing.collect" }, async ({ req }) =>
  Response.json({ bills: await listBills(req.nextUrl.searchParams.get("date") ?? todayIST()) }));
