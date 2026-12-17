import type { NotificationChannel } from "@/generated/prisma/enums";
import { adminDb } from "@/server/db/client";

/**
 * Provider-agnostic notifications. Every message is recorded in the Notification table, then handed
 * to the provider for its channel. Providers here only log (dev); to go live, set
 * NOTIFY_WEBHOOK_URL, or implement `ChannelProvider` for a specific gateway and register it.
 */
export interface Message {
  channel: NotificationChannel;
  /** Template key, e.g. "cafe.approved". */
  template: string;
  /** Email address or E.164 phone. */
  to: string;
  subject?: string;
  body: string;
  cafeId?: string;
  userId?: string;
  payload?: Record<string, unknown>;
}

export interface ChannelProvider {
  send(msg: Message): Promise<void>;
}

const consoleProvider: ChannelProvider = {
  async send(msg) {
    // Never log OTP bodies in production.
    if (process.env.NODE_ENV === "production") return;
    console.log(`[notify:${msg.channel}] → ${msg.to}  ${msg.subject ? `«${msg.subject}» ` : ""}${msg.body}`);
  },
};

/**
 * Set NOTIFY_WEBHOOK_URL to deliver real messages: each one is POSTed as JSON to your relay
 * (an SMS/WhatsApp/email gateway, or an automation tool that forwards to them).
 */
const webhookProvider: ChannelProvider = {
  async send(msg) {
    const res = await fetch(process.env.NOTIFY_WEBHOOK_URL!, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(process.env.NOTIFY_WEBHOOK_TOKEN ? { Authorization: `Bearer ${process.env.NOTIFY_WEBHOOK_TOKEN}` } : {}) },
      body: JSON.stringify({ channel: msg.channel, template: msg.template, to: msg.to, subject: msg.subject ?? null, body: msg.body }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`notification relay answered ${res.status}`);
  },
};

const outbound: ChannelProvider = { send: (msg) => (process.env.NOTIFY_WEBHOOK_URL ? webhookProvider : consoleProvider).send(msg) };

const providers: Partial<Record<NotificationChannel, ChannelProvider>> = {
  EMAIL: outbound,
  SMS: outbound,
  WHATSAPP: outbound,
  IN_APP: { async send() {} },
};

export function registerProvider(channel: NotificationChannel, provider: ChannelProvider) {
  providers[channel] = provider;
}

export async function notify(msg: Message): Promise<void> {
  const row = await adminDb.notification.create({
    data: {
      cafeId: msg.cafeId ?? null,
      userId: msg.userId ?? null,
      channel: msg.channel,
      template: msg.template,
      recipient: msg.to,
      // Bodies of OTP messages are not stored.
      payload: msg.template === "otp" ? {} : { subject: msg.subject, body: msg.body, ...msg.payload },
    },
  });
  try {
    await providers[msg.channel]?.send(msg);
    await adminDb.notification.update({ where: { id: row.id }, data: { status: "SENT", sentAt: new Date() } });
  } catch (e) {
    await adminDb.notification.update({
      where: { id: row.id },
      data: { status: "FAILED", error: e instanceof Error ? e.message.slice(0, 300) : "send failed" },
    });
  }
}
