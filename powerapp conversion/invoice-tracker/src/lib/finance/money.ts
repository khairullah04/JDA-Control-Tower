// Money. An amount is a whole number of minor units (sen, cents) with its currency code beside it; it is
// never a floating-point fraction. Anything that multiplies or divides goes through BigInt.
// One rounding rule everywhere: half away from zero, to the minor unit, the same as Excel's ROUND.
// Ported unchanged from the previous system (web/control-tower/invoices/js/finance/money.js).

/** Whole minor units (sen, cents): 123456 is MYR 1,234.56. */
export type Minor = number;
/** Three-letter currency code: MYR, USD… */
export type Currency = string;

const ZERO_DECIMAL = ["JPY", "KRW", "VND", "IDR"];
export const exponent = (currency: Currency): number => (ZERO_DECIMAL.includes(currency) ? 0 : 2);
const RATE_DP = 8;
const pow10 = (n: number) => 10n ** BigInt(n);

export function roundDiv(n: bigint | number, d: bigint | number): bigint {
  let a = BigInt(n);
  let b = BigInt(d);
  if (b < 0n) {
    a = -a;
    b = -b;
  }
  const q = (2n * (a < 0n ? -a : a) + b) / (2n * b);
  return a < 0n ? -q : q;
}

// "1,234.5" or 1234.5 -> a BigInt holding `dp` decimals, or null when it is not a plain decimal number.
function scaled(value: unknown, dp: number): bigint | null {
  const m = String(value ?? "")
    .replace(/[,\s]/g, "")
    .match(/^(-?)(\d*)(?:\.(\d*))?$/);
  if (!m || !(m[2] || m[3])) return null;
  const frac = m[3] || "";
  const n = roundDiv(BigInt((m[2] || "0") + frac.padEnd(dp, "0")), pow10(Math.max(frac.length - dp, 0)));
  return m[1] ? -n : n;
}
function unscaled(n: bigint, dp: number): string {
  const s = (n < 0n ? -n : n).toString().padStart(dp + 1, "0");
  return (n < 0n ? "-" : "") + (dp ? `${s.slice(0, -dp)}.${s.slice(-dp)}`.replace(/0+$/, "").replace(/\.$/, "") : s);
}
// A value that must be a rate (normRate checked it): its BigInt form.
function rateOf(rate: string): bigint {
  const n = scaled(rate, RATE_DP);
  if (n === null) throw new Error(`Not a rate: ${rate}`);
  return n;
}

// What someone typed (or a spreadsheet cell) -> minor units; null if it is not a number.
export function toMinor(value: unknown, currency: Currency = "MYR"): Minor | null {
  const n = scaled(value, exponent(currency));
  return n === null || n > BigInt(Number.MAX_SAFE_INTEGER) || n < -BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(n);
}
// 123456 -> "1,234.56". `plain` leaves out the thousands separators (form fields, spreadsheets).
export function fmt(minor: Minor | null | undefined, currency: Currency = "MYR", plain = false): string {
  if (minor == null) return "";
  const e = exponent(currency);
  const s = String(Math.abs(minor)).padStart(e + 1, "0");
  const whole = e ? s.slice(0, -e) : s;
  return (
    (minor < 0 ? "-" : "") + (plain ? whole : whole.replace(/\B(?=(\d{3})+$)/g, ",")) + (e ? "." + s.slice(-e) : "")
  );
}
export const money = (minor: Minor | null | undefined, currency: Currency = "MYR"): string =>
  minor == null ? "" : `${currency} ${fmt(minor, currency)}`;
// Headline figures (cards, KPIs, the timeline) are shown to the whole ringgit, by the same rounding rule.
export const ringgit = (sen: Minor | null | undefined): string => "RM " + fmt(Number(roundDiv(sen || 0, 100)), "JPY");

// A rate is kept as the decimal text that was entered ("4.449824"): units of MYR for one unit of the currency.
export function normRate(value: unknown): string | null {
  const n = scaled(value, RATE_DP);
  return n === null || n <= 0n ? null : unscaled(n, RATE_DP);
}
export function convert(minor: Minor, from: Currency, rate: string, to: Currency = "MYR"): Minor {
  return Number(roundDiv(BigInt(minor) * rateOf(rate) * pow10(exponent(to)), pow10(exponent(from) + RATE_DP)));
}
// The rate that turns `minor` of `from` into `toMinorUnits` of `to` (records imported with both amounts but no rate).
export const impliedRate = (minor: Minor, from: Currency, toMinorUnits: Minor, to: Currency = "MYR"): string =>
  unscaled(
    roundDiv(BigInt(toMinorUnits) * pow10(exponent(from) + RATE_DP), BigInt(minor) * pow10(exponent(to))),
    RATE_DP,
  );
// A rate quoted per `unit` (Bank Negara quotes JPY per 100) -> the rate for one.
export const perUnit = (rate: string, unit: number): string => unscaled(roundDiv(rateOf(rate), BigInt(unit)), RATE_DP);

// Tax rates are whole basis points: 8% = 800.
export const percentage = (minor: Minor, bps: number): Minor => Number(roundDiv(BigInt(minor) * BigInt(bps), 10000n));
export function toBps(percent: unknown): number | null {
  const n = scaled(percent, 2);
  return n === null || n < 0n || n > 10000n ? null : Number(n);
}
export const fromBps = (bps: number): string => unscaled(BigInt(bps), 2);
// The amount before tax inside a tax-inclusive one.
export const beforeTax = (grossMinor: Minor, bps: number): Minor =>
  Number(roundDiv(BigInt(grossMinor) * 10000n, 10000n + BigInt(bps)));
