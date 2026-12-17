/** What a UPI ID looks like: name@bank. */
export const UPI_ID_RE = /^[\w.-]{2,}@[a-zA-Z][\w.-]+$/;

/** The UPI ID inside a payment QR's text (`upi://pay?pa=name@bank&…`), or null if there isn't one. */
export function upiIdFromQr(text: string): string | null {
  const trimmed = text.trim();
  if (!/^upi:\/\//i.test(trimmed)) return null;
  const id = new URLSearchParams(trimmed.slice(trimmed.indexOf("?") + 1)).get("pa")?.trim() ?? "";
  return id.length <= 80 && UPI_ID_RE.test(id) ? id : null;
}
