// Pure Airport FIDS split-flap diff & BigInt decimal comparison helpers.

export interface FlapSeg {
  text: string;
  flip: boolean;
  old: string;
}

export type FlapToken =
  | { kind: "space"; text: string }
  | { kind: "num"; text: string; chars: FlapSeg[] }
  | { kind: "word"; text: string; flip: boolean; old: string };

const NUMERIC_TOKEN = /^[+\-]?[\d.,:/%]*\d[\d.,:/%]*$/;
const GRAPHEMES =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter("th", { granularity: "grapheme" })
    : null;

/** Grapheme clusters so Thai vowels and tone marks never separate from their base character. */
export function graphemes(s: string): string[] {
  return GRAPHEMES ? Array.from(GRAPHEMES.segment(s), (x) => x.segment) : Array.from(s);
}

function splitDot(s: string): [string, string | null] {
  const i = s.indexOf(".");
  return i < 0 ? [s, null] : [s.slice(0, i), s.slice(i + 1)];
}

function pushSeg(out: FlapSeg[], text: string, flip: boolean, old: string): void {
  const last = out[out.length - 1];
  if (!flip && last && !last.flip) {
    last.text += text;
  } else {
    out.push({ text, flip, old: flip ? old : "" });
  }
}

/**
 * Decimal-point aligned character diff: integer part is right-aligned, "." anchors to ".",
 * and fraction part is left-aligned so unchanged digits remain completely calm.
 */
export function numericChars(prev: string | undefined, next: string): FlapSeg[] {
  const out: FlapSeg[] = [];
  const [ni, nf] = splitDot(next);
  const [pi, pf] = prev === undefined ? ["", null] : splitDot(prev);
  const a = graphemes(pi);
  const b = graphemes(ni);
  const off = a.length - b.length;

  for (let j = 0; j < b.length; j++) {
    const ch = b[j];
    const old = a[j + off] ?? "";
    pushSeg(out, ch, prev === undefined || old !== ch, old);
  }

  if (nf !== null) {
    pushSeg(out, ".", prev === undefined || pf === null, pf === null ? "" : ".");
    const fa = graphemes(pf ?? "");
    const fb = graphemes(nf);
    for (let j = 0; j < fb.length; j++) {
      const ch = fb[j];
      const old = fa[j] ?? "";
      pushSeg(out, ch, prev === undefined || old !== ch, old);
    }
  }
  return out;
}

function tokenize(s: string): string[] {
  return s.split(/(\s+|[()])/).filter((t) => t !== "");
}

/**
 * Tokenize `next` and diff against `prev`; whitespace and parentheses remain calm separators,
 * numeric tokens flip digit-by-digit cleanly, and words flip only when changed.
 */
export function flapTokens(prev: string, next: string): FlapToken[] {
  const nt = tokenize(next);
  const ptRaw = tokenize(prev);
  const aligned = prev === next || ptRaw.length === nt.length;

  return nt.map((tok, i): FlapToken => {
    if (/^\s+$/.test(tok)) return { kind: "space", text: tok };
    const old = aligned ? ptRaw[i] : undefined;
    if (NUMERIC_TOKEN.test(tok)) {
      if (old === tok) {
        return { kind: "num", text: tok, chars: [{ text: tok, flip: false, old: "" }] };
      }
      return {
        kind: "num",
        text: tok,
        chars: numericChars(old !== undefined && NUMERIC_TOKEN.test(old) ? old : undefined, tok),
      };
    }
    return { kind: "word", text: tok, flip: old !== tok, old: old ?? "" };
  });
}

/** Extract the primary numeric token from a display label (e.g. "+1.37%" or "59,758.7 USDT"). */
export function leadNumber(v: string): string {
  const arrowIdx = v.lastIndexOf("→");
  const tail = (arrowIdx >= 0 ? v.slice(arrowIdx + 1) : v).trim();
  return tail.split(/[\s()]+/).find((t) => NUMERIC_TOKEN.test(t)) ?? "";
}

interface ParsedDec {
  neg: boolean;
  int: string;
  frac: string;
}

function parsePlainDecimal(raw: string): ParsedDec | null {
  const cleaned = raw.replace(/[,\s]/g, "").replace(/(USDT|U|%)$/i, "");
  const m = /^([+\-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))$/.exec(cleaned);
  if (!m) return null;
  const intPart = (m[2] ?? "0").replace(/^0+(?=\d)/, "") || "0";
  const fracPart = m[3] ?? m[4] ?? "";
  const isZero = intPart === "0" && /^0*$/.test(fracPart);
  return {
    neg: !isZero && m[1] === "-",
    int: intPart,
    frac: fracPart,
  };
}

/**
 * Exact BigInt comparison between two formatted decimal display strings (e.g. prices or %).
 * Returns `1` if next > prev, `-1` if next < prev, `0` if equal or unparseable.
 */
export function compareFormattedDecimals(prev: string, next: string): -1 | 0 | 1 {
  if (prev === next) return 0;
  const a = parsePlainDecimal(leadNumber(prev) || prev);
  const b = parsePlainDecimal(leadNumber(next) || next);
  if (!a || !b) return 0;

  const scale = Math.max(a.frac.length, b.frac.length);
  const av = (a.neg ? -1n : 1n) * BigInt(a.int + a.frac.padEnd(scale, "0"));
  const bv = (b.neg ? -1n : 1n) * BigInt(b.int + b.frac.padEnd(scale, "0"));

  if (bv > av) return 1;
  if (bv < av) return -1;
  return 0;
}
