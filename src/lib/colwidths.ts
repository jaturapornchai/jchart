export function normalizePercentages(weights: readonly number[]): number[] {
  if (weights.length === 0) return [];
  const safe = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 1));
  const sum = safe.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 100 / weights.length);
  const raw = safe.map((w) => (w / sum) * 100);
  const rounded = raw.map((v) => Math.round(v * 100) / 100);
  const diff = Math.round((100 - rounded.reduce((a, b) => a + b, 0)) * 100) / 100;
  rounded[rounded.length - 1] = Math.max(1, Math.round((rounded[rounded.length - 1] + diff) * 100) / 100);
  return rounded;
}

export function redistributeColumnPercentages(
  current: readonly number[],
  index: number,
  deltaPct: number,
  minPcts: readonly number[],
): number[] {
  const n = current.length;
  if (n <= 1 || index < 0 || index >= n) return [...current];
  const next = [...current];
  const minSelf = minPcts[index] ?? 4;
  const neighbor = index < n - 1 ? index + 1 : index - 1;
  const minNeighbor = minPcts[neighbor] ?? 4;
  const maxGrow = next[neighbor] - minNeighbor;
  const maxShrink = next[index] - minSelf;
  let applied = deltaPct;
  if (applied > 0) applied = Math.min(applied, Math.max(0, maxGrow));
  else applied = -Math.min(-applied, Math.max(0, maxShrink));

  // If immediate neighbor hits its floor while growing, borrow smoothly from remaining columns
  if (deltaPct > 0 && applied < deltaPct) {
    let rem = deltaPct - applied;
    next[index] += applied;
    next[neighbor] -= applied;
    for (let i = n - 1; i >= 0 && rem > 0.01; i--) {
      if (i === index || i === neighbor) continue;
      const avail = Math.max(0, next[i] - (minPcts[i] ?? 4));
      const take = Math.min(avail, rem);
      next[i] -= take;
      next[index] += take;
      rem -= take;
    }
  } else {
    next[index] += applied;
    next[neighbor] -= applied;
  }
  return normalizePercentages(next);
}

/** Parse numeric cell values including trailing parenthetical text like "+1.12 (+0.56%)" or "-0.70 (-0.35%)". */
export function parseSortableNum(v: string | number): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  if (!s || s === "-") return null;
  const primary = s.replace(/\s*\([^)]*\)\s*$/, "").replace(/\s*(?:USDT|USD)\s*$/i, "").replace(/[,%$\s]/g, "");
  if (!primary || !/^[+-]?\d+(?:\.\d+)?$/.test(primary)) return null;
  const n = Number(primary);
  return Number.isFinite(n) ? n : null;
}

/** Compare table cell values numerically when possible (valid numbers > missing "-"), else Thai locale numeric string compare. */
export function cmpTableVal(a: string | number, b: string | number): number {
  const na = parseSortableNum(a);
  const nb = parseSortableNum(b);
  if (na !== null && nb !== null) return na - nb;
  if (na !== null) return 1;
  if (nb !== null) return -1;
  return String(a).localeCompare(String(b), "th", { numeric: true });
}
