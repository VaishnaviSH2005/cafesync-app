import type { CafeStatus } from "@/generated/prisma/enums";

export type CafeAction = "approve" | "reject" | "suspend" | "reactivate" | "resubmit";

/**
 * The approval state machine.
 *
 *   PENDING ──approve──▶ APPROVED ──suspend──▶ SUSPENDED
 *      │                    ▲                       │
 *    reject                 └─────reactivate────────┘
 *      ▼
 *   REJECTED ──resubmit (by owner)──▶ PENDING
 */
export const TRANSITIONS: Record<CafeAction, { from: readonly CafeStatus[]; to: CafeStatus; needsReason: boolean }> = {
  approve: { from: ["PENDING"], to: "APPROVED", needsReason: false },
  reject: { from: ["PENDING"], to: "REJECTED", needsReason: true },
  suspend: { from: ["APPROVED"], to: "SUSPENDED", needsReason: true },
  reactivate: { from: ["SUSPENDED"], to: "APPROVED", needsReason: false },
  resubmit: { from: ["REJECTED"], to: "PENDING", needsReason: false },
};

export function canTransition(action: CafeAction, from: CafeStatus): boolean {
  return TRANSITIONS[action].from.includes(from);
}

/** Actions an admin can currently take on a cafe in `status` (drives which buttons render). */
export function availableActions(status: CafeStatus): CafeAction[] {
  return (["approve", "reject", "suspend", "reactivate"] as const).filter((a) => canTransition(a, status));
}
