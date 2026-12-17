import { AlertTriangle, Check, CheckCircle2, ExternalLink, Eye, FileText, Play, XCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { CafePermissions } from "@/components/admin/cafe-permissions";
import { CafePlanPanel } from "@/components/admin/cafe-plan-panel";
import { ReasonDialog } from "@/components/admin/reason-dialog";
import { ResetPassword } from "@/components/admin/reset-password";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { requirePage } from "@/server/auth/page-guard";
import { getCafeDetail } from "@/server/platform/cafes";
import { cafeSubscription } from "@/server/platform/operations";
import { availableActions } from "@/server/platform/transitions";
import { summarize, verificationChecks, type CheckLevel } from "@/server/platform/verification";
import { signedFileUrl } from "@/server/security/signed";
import { publicUrl } from "@/server/storage";
import { approveCafe, impersonateAction, reactivateCafe, rejectCafe, suspendCafe } from "../../actions";

export const metadata: Metadata = { title: "Café details" };
export const dynamic = "force-dynamic";

const DOC_LABEL: Record<string, string> = { TRADE_LICENCE: "Trade licence", ID_PROOF: "Owner ID proof", FSSAI: "FSSAI", GST: "GST", PAN: "PAN", OTHER: "Other" };
const when = (d: Date) => d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-6 shadow-card">
      <h2 className="mb-4 font-serif text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}
const LEVEL: Record<CheckLevel, { icon: typeof Check; cls: string }> = {
  pass: { icon: CheckCircle2, cls: "text-success" },
  warn: { icon: AlertTriangle, cls: "text-gold-600" },
  fail: { icon: XCircle, cls: "text-destructive" },
};
function CheckRow({ label, level, detail }: { label: string; level: CheckLevel; detail: string }) {
  const { icon: Icon, cls } = LEVEL[level];
  return (
    <li className="flex gap-2.5">
      <Icon className={`mt-0.5 size-4.5 shrink-0 ${cls}`} aria-label={level} />
      <div><p className="text-sm font-semibold">{label}</p><p className="text-xs text-muted-foreground">{detail}</p></div>
    </li>
  );
}
const Row = ({ k, v }: { k: string; v?: React.ReactNode }) => (
  <div><dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{k}</dt><dd className="mt-0.5 text-sm font-medium break-words">{v || "—"}</dd></div>
);

export default async function CafeDetail({ params }: PageProps<"/admin/cafes/[id]">) {
  await requirePage({ roles: ["SUPER_ADMIN"] });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const detail = await getCafeDetail(id);
  if (!detail) notFound();
  const { cafe, audit, notifications, duplicates } = detail;
  const billing = await cafeSubscription(cafe.id);
  const owner = cafe.users.find((u) => u.role === "OWNER");
  const actions = availableActions(cafe.status);
  const logo = publicUrl(cafe.logoUrl);
  const idField = { cafeId: cafe.id };
  const social = cafe.social as { instagram?: string; facebook?: string; website?: string };
  const hours = cafe.openingHours as Record<string, { open: string; close: string; closed: boolean }>;
  const sub = cafe.subscriptions[0];
  const cover = publicUrl(cafe.coverUrl);
  const checks = verificationChecks({
    fssai: cafe.fssai, gstin: cafe.gstin, pan: cafe.pan, pincode: cafe.pincode, latitude: cafe.latitude, longitude: cafe.longitude,
    phones: cafe.phones, documentTypes: cafe.documents.map((d) => d.type), ownerPhoneVerified: !!owner?.phoneVerifiedAt, duplicates,
  });
  const tally = summarize(checks);
  const hasPin = cafe.latitude != null && cafe.longitude != null;
  const bbox = hasPin ? [cafe.longitude! - 0.004, cafe.latitude! - 0.003, cafe.longitude! + 0.004, cafe.latitude! + 0.003].join("%2C") : "";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Link href="/admin/cafes" className="text-sm font-semibold text-primary hover:underline">← All cafés</Link>

      <header className="flex flex-wrap items-start gap-5 rounded-xl border bg-card p-6 shadow-card">
        <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-cream-200 font-serif text-3xl font-semibold text-cherry-700">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo ? <img src={logo} alt="" className="size-full object-cover" /> : cafe.name[0]}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-serif text-3xl font-semibold">{cafe.name}</h1>
            <StatusBadge status={cafe.status} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">/{cafe.slug} · {cafe.locality}, {cafe.city} {cafe.pincode}</p>
          {cafe.statusReason && (cafe.status === "REJECTED" || cafe.status === "SUSPENDED") && (
            <p className="mt-3 rounded-lg bg-cherry-50 px-3.5 py-2.5 text-sm text-cherry-900"><b>Reason shown to the café:</b> {cafe.statusReason}</p>
          )}
        </div>

        <div className="flex w-full flex-wrap gap-2 border-t pt-4">
          {actions.includes("approve") && (
            <form action={approveCafe}><input type="hidden" name="cafeId" value={cafe.id} /><Button type="submit"><Check /> Approve</Button></form>
          )}
          {actions.includes("reject") && (
            <ReasonDialog trigger="Reject…" title={`Reject ${cafe.name}`} description="The owner receives this reason by email and SMS and can fix the details and resubmit."
              confirmLabel="Reject registration" action={rejectCafe} fields={idField} />
          )}
          {actions.includes("suspend") && (
            <ReasonDialog trigger="Suspend…" title={`Suspend ${cafe.name}`} description="All of this café's staff are signed out immediately and customers can no longer order."
              confirmLabel="Suspend café" action={suspendCafe} fields={idField} />
          )}
          {actions.includes("reactivate") && (
            <form action={reactivateCafe}><input type="hidden" name="cafeId" value={cafe.id} /><Button type="submit"><Play /> Reactivate</Button></form>
          )}
          <span className="mx-1 hidden w-px bg-border sm:block" />
          {owner && <ResetPassword cafeId={cafe.id} ownerEmail={owner.email} />}
          <form action={impersonateAction}><input type="hidden" name="cafeId" value={cafe.id} />
            <Button type="submit" variant="outline"><Eye /> View as owner</Button></form>
        </div>
      </header>

      {/* ── Review: everything the admin needs to decide, on one screen ─────────────── */}
      {cafe.status === "PENDING" && (
        <p className="rounded-xl border border-gold-300 bg-gold-50 px-5 py-3 text-sm font-medium text-ink-800">
          This registration is waiting for your decision. Go through the checks and the uploaded documents below, then approve or reject at the top.
        </p>
      )}

      <section className="rounded-xl border bg-card p-6 shadow-card">
        <div className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="font-serif text-xl font-semibold">Verification</h2>
          <p className="text-sm text-muted-foreground">
            <b className="text-success">{tally.pass} passed</b>
            {tally.warn > 0 && <> · <b className="text-gold-600">{tally.warn} to look at</b></>}
            {tally.fail > 0 && <> · <b className="text-destructive">{tally.fail} failed</b></>}
          </p>
        </div>
        <ul className="grid gap-x-8 gap-y-2.5 md:grid-cols-2">
          {checks.map((c) => <CheckRow key={c.id} {...c} />)}
        </ul>
        <p className="mt-4 text-xs text-muted-foreground">Automatic checks only catch typos and obvious mismatches — they cannot tell whether a document is genuine. Look at the documents yourself.</p>
      </section>

      <Section title="Documents the owner uploaded">
        <div className="grid gap-5 lg:grid-cols-2">
          {cafe.documents.map((d) => {
            const url = signedFileUrl(d.storageKey, 900);
            const isPdf = d.mimeType === "application/pdf";
            const entered = d.type === "TRADE_LICENCE"
              ? [["FSSAI entered", cafe.fssai], ["GSTIN entered", cafe.gstin], ["PAN entered", cafe.pan], ["Café name entered", cafe.name]]
              : [["Owner name entered", owner?.name], ["Owner phone", owner?.phone]];
            return (
              <figure key={d.id} className="overflow-hidden rounded-lg border">
                <div className="flex items-center gap-2 border-b bg-cream-100 px-4 py-2.5 text-sm font-semibold">
                  <FileText className="size-4 text-cherry-600" /> {DOC_LABEL[d.type] ?? d.type}
                  <a href={url} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                    Open full size <ExternalLink className="size-3" />
                  </a>
                </div>
                <div className="bg-cream-200">
                  {isPdf ? (
                    <iframe src={url} title={DOC_LABEL[d.type] ?? d.type} className="h-[520px] w-full bg-white" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={url} alt={DOC_LABEL[d.type] ?? d.type} className="mx-auto max-h-[520px] w-full object-contain" />
                  )}
                </div>
                <figcaption className="grid grid-cols-2 gap-x-4 gap-y-2 border-t bg-card px-4 py-3">
                  {entered.map(([k, v]) => (
                    <div key={k}><p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{k}</p><p className="text-sm font-semibold break-words">{v || "—"}</p></div>
                  ))}
                  <p className="col-span-2 text-xs text-muted-foreground">{d.fileName} · {(d.sizeBytes / 1024).toFixed(0)} KB · link expires in 15 minutes</p>
                </figcaption>
              </figure>
            );
          })}
          {cafe.documents.length === 0 && <p className="text-sm text-muted-foreground">No documents uploaded.</p>}
        </div>
      </Section>

      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <Section title="Location">
          <p className="mb-3 text-sm font-medium">{cafe.addressLine}{cafe.landmark ? ` · near ${cafe.landmark}` : ""}, {cafe.locality}, {cafe.city} {cafe.pincode}</p>
          {hasPin ? (
            <>
              <iframe title="Café location" loading="lazy" className="h-72 w-full rounded-lg border"
                src={`https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${cafe.latitude}%2C${cafe.longitude}`} />
              <a className="mt-2 inline-block text-xs font-semibold text-primary hover:underline" target="_blank" rel="noopener noreferrer"
                href={`https://www.google.com/maps?q=${cafe.latitude},${cafe.longitude}`}>Open in Google Maps ↗</a>
            </>
          ) : <p className="rounded-lg bg-cream-200 px-4 py-6 text-center text-sm text-muted-foreground">The owner did not drop a map pin.</p>}
        </Section>
        <Section title="Branding & hours">
          <div className="flex gap-3">
            {/* eslint-disable @next/next/no-img-element */}
            {cover && <img src={cover} alt="Cover" className="h-24 flex-1 rounded-lg border object-cover" />}
            {logo && <img src={logo} alt="Logo" className="size-24 rounded-lg border object-cover" />}
            {/* eslint-enable @next/next/no-img-element */}
          </div>
          <table className="mt-4 w-full text-sm">
            <tbody className="divide-y">
              {(["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const).map((d) => {
                const h = hours?.[d];
                return (
                  <tr key={d}><td className="py-1.5 font-semibold capitalize">{d}</td>
                    <td className="py-1.5 text-right text-muted-foreground">{!h || h.closed ? "Closed" : `${h.open} – ${h.close}`}</td></tr>
                );
              })}
            </tbody>
          </table>
        </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Owner">
          <dl className="grid gap-4 sm:grid-cols-2">
            <Row k="Name" v={owner?.name} /><Row k="Phone" v={owner?.phone} /><Row k="Email" v={owner?.email} />
            <Row k="Last sign-in" v={owner?.lastLoginAt ? when(owner.lastLoginAt) : "Never"} />
          </dl>
          {cafe.users.length > 1 && <p className="mt-4 text-sm text-muted-foreground">+ {cafe.users.length - 1} staff account(s)</p>}
        </Section>

        <Section title="Legal IDs">
          <dl className="grid gap-4 sm:grid-cols-3">
            <Row k="FSSAI" v={cafe.fssai} /><Row k="GSTIN" v={cafe.gstin} /><Row k="PAN" v={cafe.pan} />
          </dl>
          <p className="mt-4 text-xs text-muted-foreground">Compare these with the documents above.</p>
        </Section>

        <Section title="Café">
          <dl className="grid gap-4 sm:grid-cols-2">
            <Row k="Cuisine" v={cafe.cuisines.join(", ")} /><Row k="Tagline" v={cafe.tagline} />
            <Row k="Address" v={cafe.addressLine} /><Row k="Landmark" v={cafe.landmark} />
            <Row k="Contact" v={cafe.phones.join(", ")} />
            <Row k="Map" v={cafe.latitude != null && cafe.longitude != null ? (
              <a className="text-primary hover:underline" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps?q=${cafe.latitude},${cafe.longitude}`}>Open pin</a>) : null} />
            <Row k="Instagram" v={social.instagram} /><Row k="Website" v={social.website} />
          </dl>
          <p className="mt-4 text-xs text-muted-foreground">
            Open {Object.values(hours).filter((h) => !h.closed).length} days/week
          </p>
        </Section>

        <Section title="Operations & plan">
          <dl className="grid gap-4 sm:grid-cols-2">
            <Row k="Services" v={cafe.services.map((s) => (s === "DINE_IN" ? "Dine-in" : "Takeaway")).join(", ")} />
            <Row k="Pricing" v={cafe.gstInclusive ? "GST included" : "GST extra"} />
            <Row k="Service charge" v={`${cafe.serviceChargeBps / 100}%`} /><Row k="Printer" v={cafe.printerType.replace("THERMAL_", "Thermal ").replace("A4", "A4")} />
            <Row k="Tables requested" v={(cafe.settings as { requestedTables?: number }).requestedTables} />
            <Row k="Plan" v={sub ? `${sub.plan.name} · ${sub.status.toLowerCase()}` : "None yet"} />
            <Row k="Registered" v={when(cafe.createdAt)} /><Row k="Submitted" v={cafe.submittedAt ? when(cafe.submittedAt) : null} />
          </dl>
        </Section>
      </div>

      {cafe.status !== "PENDING" && <CafePlanPanel cafeId={cafe.id} canDelete={cafe.status === "SUSPENDED" || cafe.status === "REJECTED"} data={billing} />}
      {cafe.status !== "PENDING" && <CafePermissions cafeId={cafe.id} flags={billing.flags} />}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Section title="Activity">
          <ol className="space-y-3">
            {audit.map((a) => (
              <li key={a.id} className="flex gap-3 text-sm">
                <span className="mt-1.5 size-2 shrink-0 rounded-full bg-cherry-500" />
                <div>
                  <p><b className="font-semibold">{a.action}</b> <span className="text-muted-foreground">by {a.actor?.name ?? "system"}</span></p>
                  {typeof (a.meta as { reason?: string }).reason === "string" && <p className="text-muted-foreground">“{(a.meta as { reason: string }).reason}”</p>}
                  <p className="text-xs text-muted-foreground">{when(a.createdAt)}</p>
                </div>
              </li>
            ))}
            {audit.length === 0 && <li className="text-sm text-muted-foreground">No activity yet.</li>}
          </ol>
        </Section>
        <Section title="Messages sent">
          <ul className="space-y-3 text-sm">
            {notifications.map((n) => (
              <li key={n.id} className="flex items-center justify-between gap-3">
                <span><b className="font-semibold">{n.template}</b><span className="block text-xs text-muted-foreground">{n.channel.toLowerCase()} → {n.recipient}</span></span>
                <span className={`text-xs font-bold uppercase ${n.status === "FAILED" ? "text-destructive" : "text-success"}`}>{n.status.toLowerCase()}</span>
              </li>
            ))}
            {notifications.length === 0 && <li className="text-muted-foreground">Nothing sent yet.</li>}
          </ul>
        </Section>
      </div>
    </div>
  );
}
