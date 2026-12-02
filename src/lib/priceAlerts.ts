export interface PriceAlert {
  id: string;
  symbol: string;
  targetPrice: number;
  condition: "above" | "below";
  note: string;
  createdAt: number;
  triggeredAt: number | null;
}

export interface CreatePriceAlertInput {
  symbol: string;
  targetPrice: number;
  condition: "above" | "below";
  note?: string;
}

export interface EvaluateAlertsResult {
  triggered: PriceAlert[];
  alerts: PriceAlert[];
}

export const ALERTS_STORAGE_KEY = "jc_alerts_v1";
export const MAX_PRICE_ALERTS = 40;

function sanitizeAlert(raw: unknown): PriceAlert | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : null;
  const symbol = typeof obj.symbol === "string" && obj.symbol.trim() ? obj.symbol.trim().toUpperCase() : null;
  const targetPrice =
    typeof obj.targetPrice === "number"
      ? obj.targetPrice
      : typeof obj.targetPrice === "string" && obj.targetPrice.trim() !== ""
        ? Number(obj.targetPrice)
        : Number.NaN;
  const condition = obj.condition === "above" || obj.condition === "below" ? obj.condition : null;
  const createdAt = typeof obj.createdAt === "number" && Number.isFinite(obj.createdAt) ? obj.createdAt : Date.now();
  const triggeredAt =
    obj.triggeredAt === null || obj.triggeredAt === undefined
      ? null
      : typeof obj.triggeredAt === "number" && Number.isFinite(obj.triggeredAt)
        ? obj.triggeredAt
        : null;
  const note = typeof obj.note === "string" ? obj.note.slice(0, 120) : "";

  if (!id || !symbol || !condition || !Number.isFinite(targetPrice) || targetPrice <= 0) {
    return null;
  }
  return { id, symbol, targetPrice, condition, note, createdAt, triggeredAt };
}

function getStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadPriceAlerts(): PriceAlert[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(ALERTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: PriceAlert[] = [];
    for (const item of parsed) {
      const clean = sanitizeAlert(item);
      if (clean) out.push(clean);
      if (out.length >= MAX_PRICE_ALERTS) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function savePriceAlerts(alerts: readonly PriceAlert[]): PriceAlert[] {
  const clean: PriceAlert[] = [];
  for (const item of alerts) {
    const valid = sanitizeAlert(item);
    if (valid) clean.push(valid);
    if (clean.length >= MAX_PRICE_ALERTS) break;
  }
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota / private-mode errors safely.
    }
  }
  return clean;
}

export function addPriceAlert(input: CreatePriceAlertInput): PriceAlert[] {
  const symbol = input.symbol.trim().toUpperCase();
  if (!symbol || !Number.isFinite(input.targetPrice) || input.targetPrice <= 0) {
    return loadPriceAlerts();
  }
  const now = Date.now();
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `al_${now}_${Math.random().toString(36).slice(2, 8)}`;

  const nextAlert: PriceAlert = {
    id,
    symbol,
    targetPrice: input.targetPrice,
    condition: input.condition,
    note: (input.note ?? "").trim().slice(0, 120),
    createdAt: now,
    triggeredAt: null,
  };
  const existing = loadPriceAlerts();
  return savePriceAlerts([nextAlert, ...existing].slice(0, MAX_PRICE_ALERTS));
}

export function removePriceAlert(id: string): PriceAlert[] {
  const existing = loadPriceAlerts();
  return savePriceAlerts(existing.filter((a) => a.id !== id));
}

export function clearTriggeredAlerts(): PriceAlert[] {
  const existing = loadPriceAlerts();
  return savePriceAlerts(existing.filter((a) => a.triggeredAt === null));
}

function lookupPrice(
  priceBySymbol: ReadonlyMap<string, number> | Readonly<Record<string, number>>,
  symbol: string,
): number | undefined {
  if (priceBySymbol instanceof Map || typeof (priceBySymbol as ReadonlyMap<string, number>).get === "function") {
    return (priceBySymbol as ReadonlyMap<string, number>).get(symbol);
  }
  return (priceBySymbol as Readonly<Record<string, number>>)[symbol];
}

/**
 * Evaluate active alerts against live symbol prices without mutating input or double-triggering.
 */
export function evaluateAlerts(
  alerts: readonly PriceAlert[],
  priceBySymbol: ReadonlyMap<string, number> | Readonly<Record<string, number>>,
  nowMs = Date.now(),
): EvaluateAlertsResult {
  const triggered: PriceAlert[] = [];
  const nextAlerts: PriceAlert[] = new Array(alerts.length);

  for (let i = 0; i < alerts.length; i++) {
    const alert = alerts[i];
    if (alert.triggeredAt !== null || !Number.isFinite(alert.targetPrice) || alert.targetPrice <= 0) {
      nextAlerts[i] = alert;
      continue;
    }

    const price = lookupPrice(priceBySymbol, alert.symbol);
    if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
      nextAlerts[i] = alert;
      continue;
    }

    const hit =
      (alert.condition === "above" && price >= alert.targetPrice)
      || (alert.condition === "below" && price <= alert.targetPrice);

    if (hit) {
      const updated: PriceAlert = { ...alert, triggeredAt: nowMs };
      nextAlerts[i] = updated;
      triggered.push(updated);
    } else {
      nextAlerts[i] = alert;
    }
  }

  return { triggered, alerts: nextAlerts };
}

/**
 * Play a subtle two-tone institutional chime via Web Audio API; fails silently in headless/muted environments.
 */
export function playAlertChime(): void {
  try {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.08, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(880, 0, 0.16);
    playTone(1174.66, 0.12, 0.24);

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Headless or audio-blocked environment: ignore safely.
  }
}

export async function requestAlertNotificationPermission(): Promise<NotificationPermission | "unsupported"> {
  try {
    if (typeof window === "undefined" || typeof Notification === "undefined") {
      return "unsupported";
    }
    if (Notification.permission === "granted" || Notification.permission === "denied") {
      return Notification.permission;
    }
    return await Notification.requestPermission();
  } catch {
    return "unsupported";
  }
}

export function sendAlertNotification(alert: PriceAlert, currentPrice?: number): boolean {
  try {
    if (typeof window === "undefined" || typeof Notification === "undefined") return false;
    if (Notification.permission !== "granted") return false;

    const dirTh = alert.condition === "above" ? "ทะลุขึ้นเหนือ" : "ตัดลงต่ำกว่า";
    const priceLabel =
      typeof currentPrice === "number" && Number.isFinite(currentPrice)
        ? ` (ราคาล่าสุด ${currentPrice})`
        : "";
    const title = `JChart แจ้งเตือน ${alert.symbol}`;
    const body = `${dirTh} ${alert.targetPrice}${priceLabel}${alert.note ? ` · ${alert.note}` : ""}`;
    new Notification(title, { body });
    return true;
  } catch {
    return false;
  }
}
