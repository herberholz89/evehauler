/** Taxes and fees, from section 5.2 of the design. Rates are fractions, so 7.5% is 0.075. */

export interface Skills {
  accounting: number;
  brokerRelations: number;
  advancedBrokerRelations: number;
}

export interface Standings {
  faction: number;
  corporation: number;
}

const MINIMUM_BROKER_FEE = 100;

export function salesTaxRate(accounting: number): number {
  return 0.075 * (1 - 0.11 * skillLevel(accounting));
}

export function brokerFeeRate(brokerRelations: number, standings: Standings): number {
  return (
    0.03 -
    0.003 * skillLevel(brokerRelations) -
    0.0003 * standing(standings.faction) -
    0.0002 * standing(standings.corporation)
  );
}

export function brokerFee(orderValue: number, rate: number): number {
  return Math.max(orderValue * rate, MINIMUM_BROKER_FEE);
}

/** What changing an order costs. Values are price times quantity. */
export function priceChangeFee(
  oldValue: number,
  newValue: number,
  rate: number,
  advancedBrokerRelations: number,
): number {
  const share = 0.5 - 0.06 * skillLevel(advancedBrokerRelations);
  return share * rate * newValue + rate * Math.max(newValue - oldValue, 0);
}

function skillLevel(level: number): number {
  if (!Number.isInteger(level) || level < 0 || level > 5) {
    throw new RangeError(`Skill levels are whole numbers from 0 to 5, not ${level}`);
  }
  return level;
}

function standing(value: number): number {
  if (!(value >= -10 && value <= 10)) {
    throw new RangeError(`Standings are from -10 to 10, not ${value}`);
  }
  return value;
}
