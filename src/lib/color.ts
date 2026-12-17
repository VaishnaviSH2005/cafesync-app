/** Keep a café's chosen accent readable: white text must stay legible on top of it. */

const FALLBACK = "#9b1b30";

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Returns the colour, darkened if needed until white on it reaches 4.5:1. */
export function brandColor(hex: string | null | undefined): string {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return FALLBACK;
  let out = hex.toLowerCase();
  while (1.05 / (luminance(out) + 0.05) < 4.5) {
    out = `#${channels(out).map((c) => Math.floor(c * 0.9).toString(16).padStart(2, "0")).join("")}`;
  }
  return out;
}
