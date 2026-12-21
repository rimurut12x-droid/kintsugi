const MIN = 18;
const DEFAULT = "22";

export function pickNode(nvmrc: string | null, enginesNode: string | null): string {
  const n = nvmrc?.trim();
  if (n) {
    if (/^(lts|node|latest|stable)/i.test(n)) return DEFAULT;
    const m = n.match(/(\d+)/);
    if (m) return String(Math.max(MIN, Number(m[1])));
  }
  if (enginesNode) {
    const parts = enginesNode.split("||");
    // An open-ended range (">=18") accepts current Node, and modern dev tooling often needs it.
    const open = parts.some((p) => />/.test(p) && !/</.test(p));
    const majors = parts
      .map((part) => part.match(/(\d+)/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => Number(m[1]));
    if (majors.length) return String(Math.max(MIN, ...majors, open ? Number(DEFAULT) : 0));
  }
  return DEFAULT;
}
