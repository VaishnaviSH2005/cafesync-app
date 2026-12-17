import type { Message } from "./index";

type Out = Pick<Message, "subject" | "body">;

/** Message copy for platform events. Plain text; WhatsApp/SMS reuse `body`. */
export const templates = {
  "cafe.approved": (p: { owner: string; cafe: string; loginUrl: string }): Out => ({
    subject: `${p.cafe} is approved on CafeOS 🎉`,
    body: `Hi ${p.owner}, great news — ${p.cafe} has been approved. Sign in at ${p.loginUrl} to add your menu and tables, and start taking orders.`,
  }),
  "cafe.rejected": (p: { owner: string; cafe: string; reason: string; fixUrl: string }): Out => ({
    subject: `Action needed: ${p.cafe} registration`,
    body: `Hi ${p.owner}, we couldn't approve ${p.cafe} yet. Reason: ${p.reason}. Please sign in at ${p.fixUrl}, fix the details and resubmit — it only takes a minute.`,
  }),
  "cafe.suspended": (p: { owner: string; cafe: string; reason: string }): Out => ({
    subject: `${p.cafe} has been suspended`,
    body: `Hi ${p.owner}, ${p.cafe} has been suspended and can't take orders right now. Reason: ${p.reason}. Please contact CafeOS support to resolve this.`,
  }),
  "cafe.reactivated": (p: { owner: string; cafe: string; loginUrl: string }): Out => ({
    subject: `${p.cafe} is active again`,
    body: `Hi ${p.owner}, ${p.cafe} has been reactivated. You can sign in again at ${p.loginUrl}.`,
  }),
  "cafe.resubmitted": (p: { owner: string; cafe: string }): Out => ({
    subject: `We've received the updates for ${p.cafe}`,
    body: `Hi ${p.owner}, thanks — your updated details for ${p.cafe} are back in the review queue.`,
  }),
  "user.password_reset": (p: { owner: string }): Out => ({
    subject: "Your CafeOS password was reset",
    body: `Hi ${p.owner}, a CafeOS administrator reset your password. Use the temporary password shared with you separately, then change it from Settings.`,
  }),
} as const;

export type TemplateName = keyof typeof templates;
