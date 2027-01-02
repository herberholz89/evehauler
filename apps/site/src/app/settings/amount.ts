/** Reading and showing amounts, days and ages. */

const UNITS: [suffix: string, size: number][] = [
  ['T', 1e12],
  ['B', 1e9],
  ['M', 1e6],
  ['k', 1e3],
];
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const upToCents = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const everyDigit = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 20 });
const cents = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const threeDigits = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });
const oneDecimal = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Accepts amounts above zero such as 2B, 1.5M, 750k and 2,000,000. */
export function parseAmount(text: string): number | null {
  const match = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*([kmbt])?$/i.exec(text.trim());
  if (!match) return null;
  const [, digits = '', decimals = '', suffix] = match;
  const number = Number(digits.replaceAll(',', '') + decimals);
  const unit = UNITS.find(([name]) => name.toLowerCase() === suffix?.toLowerCase());
  const value = unit ? Math.round(number * unit[1]) : number;
  return value > 0 && Number.isFinite(value) ? value : null;
}

/** An amount to put in a field: short when nothing is lost, such as 2B, and in full otherwise. */
export function amountText(value: number): string {
  const [suffix, size] = UNITS.find(([, unitSize]) => value >= unitSize) ?? ['', 1];
  const short = `${Number((value / size).toFixed(3))}${suffix}`;
  if (suffix && parseAmount(short) === value) return short;
  return formatNumber(value);
}

/** Accepts plain numbers such as 10, 2.5 and -3. */
export function parseNumber(text: string): number | null {
  // A minus sign copied from the game or a document may not be a plain hyphen.
  const plain = text.trim().replace(/^[−–]/, '-');
  return /^[+-]?\d+(\.\d+)?$/.test(plain) ? Number(plain) : null;
}

/** Every digit and nothing else, so that it reads back as the same number. */
export function formatPlain(value: number): string {
  return everyDigit.format(value);
}

export function formatNumber(value: number): string {
  return upToCents.format(value);
}

/** Three digits are enough to compare trades. */
export function formatIsk(value: number): string {
  const size = Math.abs(value);
  if (size < 1_000) return `${upToCents.format(value)} ISK`;
  // Rounding can reach the next unit, so 999,999 is 1M and not 1,000k.
  const rounded = Number(size.toPrecision(3));
  const [suffix, unit] = UNITS.find(([, unitSize]) => rounded >= unitSize) ?? ['k', 1e3];
  const short = rounded >= 1e15 ? whole.format(size / unit) : threeDigits.format(size / unit);
  return `${value < 0 ? '-' : ''}${short}${suffix} ISK`;
}

export function formatExact(value: number): string {
  return cents.format(value);
}

export function formatDays(days: number): string {
  if (!Number.isFinite(days)) return 'no recent sales';
  if (days > 0 && days < 0.1) return 'under 0.1 days';
  return `${days < 100 ? oneDecimal.format(days) : whole.format(days)} days`;
}

export function ageText(dataTime: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(dataTime)) / 60_000);
  if (minutes < 1) return 'Prices under 1 min old';
  if (minutes < 60) return `Prices ${minutes} min old`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `Prices ${hours} h ${minutes % 60} min old`;
  return `Prices ${Math.floor(hours / 24)} days old`;
}
