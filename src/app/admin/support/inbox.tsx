"use client";

import { LifeBuoy } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { STATUS_STYLE, TicketThread, type Message } from "@/components/ticket-thread";
import { Button } from "@/components/ui/button";
import { Empty, PageHeader, Select, Textarea, useToast } from "@/components/ui/kit";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

interface Ticket { id: string; subject: string; status: string; updatedAt: string; cafe: { id: string; name: string }; from: { name: string; email: string } | null; messages: Message[] }

export function Inbox({ tickets }: { tickets: Ticket[] }) {
  const [openId, setOpenId] = useState(tickets[0]?.id ?? null);
  const open = tickets.find((t) => t.id === openId);
  const waiting = tickets.filter((t) => t.status === "OPEN").length;
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Support inbox" sub={waiting ? `${waiting} waiting for your reply` : "All caught up"} />
      {!tickets.length ? <Empty icon={<LifeBuoy />} title="No tickets" sub="When a café asks for help it appears here." /> : (
        <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
          <ul className="max-h-[70vh] space-y-2 overflow-y-auto">
            {tickets.map((t) => (
              <li key={t.id}>
                <button onClick={() => setOpenId(t.id)} aria-pressed={t.id === openId} className={cn("w-full rounded-xl border bg-card p-3 text-left", t.id === openId && "border-cherry-600 ring-2 ring-cherry-100")}>
                  <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold", STATUS_STYLE[t.status])}>{t.status}</span>
                  <p className="mt-1 truncate font-semibold">{t.subject}</p>
                  <p className="truncate text-xs text-muted-foreground">{t.cafe.name}</p>
                </button>
              </li>
            ))}
          </ul>
          {open && <Conversation key={open.id} ticket={open} />}
        </div>
      )}
    </div>
  );
}

function Conversation({ ticket }: { ticket: Ticket }) {
  const router = useRouter();
  const toast = useToast();
  const reply = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    try {
      await api(`/api/admin/tickets/${ticket.id}`, { json: Object.fromEntries(new FormData(form)) });
      form.reset(); toast("ok", "Reply sent"); router.refresh();
    } catch (err) { toast("err", (err as Error).message); }
  };
  return (
    <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-card">
      <div>
        <h2 className="font-serif text-2xl font-semibold">{ticket.subject}</h2>
        <p className="text-sm text-muted-foreground"><Link href={`/admin/cafes/${ticket.cafe.id}`} className="text-primary hover:underline">{ticket.cafe.name}</Link>{ticket.from && ` · ${ticket.from.name} (${ticket.from.email})`}</p>
      </div>
      <TicketThread messages={ticket.messages} mine="admin" />
      <form onSubmit={reply} className="space-y-2 border-t pt-4">
        <Textarea name="body" required maxLength={2000} rows={3} placeholder="Your reply…" aria-label="Reply" />
        <div className="flex gap-2">
          <Select name="status" defaultValue="PENDING" aria-label="Ticket status" className="w-56">
            <option value="PENDING">Reply (awaiting café)</option><option value="RESOLVED">Reply and resolve</option><option value="CLOSED">Reply and close</option>
          </Select>
          <Button type="submit" className="h-11">Send</Button>
        </div>
      </form>
    </section>
  );
}
