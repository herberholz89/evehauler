/** Usual price and units sold a day, from section 5.1 of the design. */

export interface DailySale {
  date: string;
  average: number;
  highest: number;
  lowest: number;
  volume: number;
}

export interface SalesSummary {
  /** Median of the daily highest prices. */
  usualPrice: number;
  /** Median of the daily average prices. */
  medianAverage: number;
  /** Estimated units bought from sell orders a day, counting days without sales as zero. */
  soldPerDay: number;
  daysSold14: number;
  daysSold30: number;
}

/** `dates` is the window to summarize, oldest first. Returns null if nothing sold in it. */
export function summarizeSales(sales: DailySale[], dates: string[]): SalesSummary | null {
  const window = new Set(dates);
  const recent = new Set(dates.slice(-14));
  const sold = sales.filter((sale) => window.has(sale.date) && sale.volume > 0);
  if (sold.length === 0) return null;

  return {
    usualPrice: median(sold.map((sale) => sale.highest)),
    medianAverage: median(sold.map((sale) => sale.average)),
    soldPerDay: sold.reduce((total, sale) => total + soldFromSellOrders(sale), 0) / dates.length,
    daysSold14: sold.filter((sale) => recent.has(sale.date)).length,
    daysSold30: sold.length,
  };
}

/**
 * Sales to buy orders happen near the day's lowest price and sales from sell orders near the
 * highest, so where the average falls between them says how the volume was split.
 */
function soldFromSellOrders({ average, highest, lowest, volume }: DailySale): number {
  const spread = highest - lowest;
  if (spread <= lowest * 0.001) return volume / 2;
  const share = (average - lowest) / spread;
  return volume * Math.min(Math.max(share, 0), 1);
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? NaN;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? NaN) + upper) / 2;
}
