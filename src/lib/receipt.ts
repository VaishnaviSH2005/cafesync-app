/**
 * The receipt as plain data, plus its ESC/POS rendering for 80mm / 58mm thermal printers.
 * Thermal printers only speak ASCII reliably, so ₹ prints as "Rs." and other scripts are dropped.
 */
export interface ReceiptItem { name: string; detail: string | null; qty: number; unitPaise: number; totalPaise: number }

export interface Receipt {
  cafe: { name: string; address: string; phone: string | null; gstin: string | null; fssai: string | null; logo: string | null; accent: string };
  billNo: number;
  status: "OPEN" | "PAID" | "VOID";
  dateIso: string;
  table: string;
  customerName: string | null;
  items: ReceiptItem[];
  gstInclusive: boolean;
  subtotalPaise: number;
  discountPaise: number;
  couponCode: string | null;
  serviceChargePaise: number;
  taxBreakup: { rateBps: number; taxable: number; cgst: number; sgst: number }[];
  roundOffPaise: number;
  tipPaise: number;
  totalPaise: number;
  paidPaise: number;
  payments: { mode: string; amountPaise: number }[];
  upi: string | null;
  footer: string;
}

export interface KitchenTicket {
  orderNo: number;
  table: string;
  dateIso: string;
  note: string | null;
  items: { qty: number; name: string; detail: string | null; note: string | null }[];
}

export type PaperWidth = 80 | 58;
export const columnsFor = (width: PaperWidth) => (width === 58 ? 32 : 48);

export const ascii = (s: string) => s.replace(/₹/g, "Rs.").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/é/g, "e").replace(/[^\x20-\x7e]/g, "").replace(/\s+/g, " ").trim();

const money = (p: number) => (p / 100).toFixed(2);

export function wrap(text: string, width: number): string[] {
  const words = ascii(text).split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (let word of words) {
    while (word.length > width) {
      if (line) { lines.push(line); line = ""; }
      lines.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += ` ${word}`;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/** Left text and right text on one line (left is wrapped if it doesn't fit). */
export function columns(left: string, right: string, width: number): string[] {
  const r = ascii(right);
  const room = Math.max(1, width - r.length - 1);
  const l = wrap(left, room);
  const first = l[0] + " ".repeat(Math.max(1, width - l[0].length - r.length)) + r;
  return [first, ...l.slice(1)];
}

class Escpos {
  private out: number[] = [0x1b, 0x40]; // initialise
  raw(...b: number[]) { this.out.push(...b); return this; }
  line(text = "") { for (const ch of text) this.out.push(ch.charCodeAt(0) & 0x7f); this.out.push(0x0a); return this; }
  lines(all: string[]) { all.forEach((l) => this.line(l)); return this; }
  align(a: "left" | "center") { return this.raw(0x1b, 0x61, a === "center" ? 1 : 0); }
  bold(on: boolean) { return this.raw(0x1b, 0x45, on ? 1 : 0); }
  big(on: boolean) { return this.raw(0x1d, 0x21, on ? 0x11 : 0x00); }
  rule(width: number) { return this.line("-".repeat(width)); }
  qr(data: string, size = 6) {
    const bytes = Buffer.from(data, "utf8");
    const len = bytes.length + 3;
    this.raw(0x1d, 0x28, 0x6b, 4, 0, 49, 65, 50, 0);
    this.raw(0x1d, 0x28, 0x6b, 3, 0, 49, 67, size);
    this.raw(0x1d, 0x28, 0x6b, 3, 0, 49, 69, 49);
    this.raw(0x1d, 0x28, 0x6b, len & 0xff, len >> 8, 49, 80, 48);
    for (const b of bytes) this.out.push(b);
    return this.raw(0x1d, 0x28, 0x6b, 3, 0, 49, 81, 48);
  }
  done() { this.raw(0x0a, 0x0a, 0x0a, 0x1d, 0x56, 66, 0); return Buffer.from(this.out); }
}

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

export function receiptEscpos(r: Receipt, width: PaperWidth): Buffer {
  const w = columnsFor(width);
  const p = new Escpos();
  p.align("center").bold(true).lines(wrap(r.cafe.name, w)).bold(false);
  if (r.cafe.address) p.lines(wrap(r.cafe.address, w));
  if (r.cafe.phone) p.line(ascii(`Ph: ${r.cafe.phone}`));
  if (r.cafe.gstin) p.line(`GSTIN: ${r.cafe.gstin}`);
  if (r.cafe.fssai) p.line(`FSSAI: ${r.cafe.fssai}`);
  p.align("left").rule(w);
  p.lines(columns(`Bill ${r.billNo}`, when(r.dateIso), w));
  p.lines(wrap(`${r.table}${r.customerName ? ` | ${r.customerName}` : ""}`, w));
  if (r.status === "VOID") p.align("center").bold(true).line("*** VOID ***").bold(false).align("left");
  p.rule(w);
  for (const i of r.items) {
    p.lines(columns(`${i.qty} x ${i.name}`, money(i.totalPaise), w));
    if (i.detail) p.lines(wrap(i.detail, w - 4).map((l) => `    ${l}`));
  }
  p.rule(w);
  p.lines(columns("Subtotal", money(r.subtotalPaise), w));
  if (r.discountPaise) p.lines(columns(`Discount${r.couponCode ? ` (${r.couponCode})` : ""}`, `-${money(r.discountPaise)}`, w));
  if (r.serviceChargePaise) p.lines(columns("Service charge (optional)", money(r.serviceChargePaise), w));
  for (const t of r.taxBreakup) {
    if (!t.cgst && !t.sgst) continue;
    p.lines(columns(`CGST ${t.rateBps / 200}% on ${money(t.taxable)}`, money(t.cgst), w));
    p.lines(columns(`SGST ${t.rateBps / 200}% on ${money(t.taxable)}`, money(t.sgst), w));
  }
  if (r.roundOffPaise) p.lines(columns("Round off", money(r.roundOffPaise), w));
  if (r.tipPaise) p.lines(columns("Tip", money(r.tipPaise), w));
  p.rule(w).bold(true).lines(columns("TOTAL", `Rs. ${money(r.totalPaise)}`, w)).bold(false);
  if (r.gstInclusive) p.line("Prices include GST");
  for (const pay of r.payments) p.lines(columns(`Paid by ${pay.mode}`, money(pay.amountPaise), w));
  p.rule(w).align("center");
  if (r.upi) { p.line("Scan to pay by UPI").qr(r.upi, width === 58 ? 5 : 6).line(); }
  p.lines(wrap(r.footer, w));
  return p.done();
}

export function kotEscpos(k: KitchenTicket, width: PaperWidth): Buffer {
  const w = columnsFor(width);
  const p = new Escpos();
  p.align("center").bold(true).big(true).line(ascii(k.table).slice(0, Math.floor(w / 2))).big(false).line(`ORDER ${k.orderNo}`).bold(false).line(when(k.dateIso)).align("left").rule(w);
  for (const i of k.items) {
    p.bold(true).lines(wrap(`${i.qty} x ${i.name}`, w)).bold(false);
    if (i.detail) p.lines(wrap(i.detail, w - 4).map((l) => `    ${l}`));
    if (i.note) p.lines(wrap(`** ${i.note}`, w - 4).map((l) => `    ${l}`));
  }
  if (k.note) p.rule(w).lines(wrap(`Note: ${k.note}`, w));
  return p.done();
}

export function testEscpos(cafeName: string, printerName: string, width: PaperWidth): Buffer {
  const w = columnsFor(width);
  return new Escpos().align("center").bold(true).lines(wrap(cafeName, w)).bold(false).line("Test print").lines(wrap(printerName, w)).line(`${width}mm - ${w} columns`).rule(w).line("1234567890".repeat(5).slice(0, w)).done();
}
