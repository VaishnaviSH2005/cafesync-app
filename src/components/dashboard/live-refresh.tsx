"use client";

import { useLiveOrders } from "@/app/dashboard/orders/orders-board";

/** Re-renders the server page whenever an order changes. */
export function LiveRefresh() {
  useLiveOrders();
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-success">
      <span className="size-2 animate-pulse rounded-full bg-success" /> Live
    </span>
  );
}
