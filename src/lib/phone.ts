/** Indian mobile numbers: 10 digits starting 6-9, optionally prefixed +91 / 91 / 0. Returns E.164 or null. */
export function normalizeIndianPhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, "").replace(/^\+/, "");
  const m = /^(?:91|0)?([6-9]\d{9})$/.exec(digits);
  return m ? `+91${m[1]}` : null;
}
