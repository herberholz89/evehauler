import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { brokerFeeRate, HUB_IDS, HUBS, isCrowded, priceChangeFee } from '@evehauler/trading';
import type { HubFile, HubId, Line, TripSettings } from '@evehauler/trading';
import { PriceService } from '../prices/price.service';
import { formatDays, formatExact, formatIsk, formatNumber } from '../settings/amount';
import { daysOfSales } from './trip-advice';

@Component({
  selector: 'app-item-panel',
  template: `
    @let item = line();
    <div class="panel">
      <section>
        <h3>How the profit is worked out</h3>
        <dl class="breakdown">
          @for (row of breakdown(); track row.name) {
            <div [class.total]="row.name === 'Profit'">
              <dt>{{ row.name }}</dt>
              <dd>{{ row.amount }}</dd>
              <dd class="note">{{ row.note }}</dd>
            </div>
          }
        </dl>
      </section>

      <section>
        <h3>Days of stock at each hub</h3>
        <ul class="hubs">
          @for (hub of stock(); track hub.id) {
            <li>
              <span>{{ hub.name }}</span>
              {{ hub.stock }}
              @if (hub.role) {
                <strong>{{ hub.role }}</strong>
              }
            </li>
          }
        </ul>
        <p class="hint">Fairly priced stock, divided by what sells in a day across the region.</p>
      </section>

      <section>
        <h3>Selling in {{ destinationName() }}</h3>
        <dl class="facts">
          @for (fact of facts(); track fact.name) {
            <div>
              <dt>{{ fact.name }}</dt>
              <dd>{{ fact.value }}</dd>
            </div>
          }
        </dl>
        @if (sellsNow()) {
          <h3>Buy orders used in {{ destinationName() }}</h3>
          <ul class="orders">
            @for (order of item.soldTo; track $index) {
              <li>{{ number(order[1]) }} at {{ exact(order[0]) }} ISK</li>
            }
          </ul>
        }
      </section>

      <section>
        <h3>Orders used in {{ sourceName() }}</h3>
        <ul class="orders">
          @for (level of item.levels; track $index) {
            <li>{{ number(level[1]) }} at {{ exact(level[0]) }} ISK</li>
          }
        </ul>
      </section>
    </div>
  `,
})
export class ItemPanel {
  readonly line = input.required<Line>();
  readonly source = input.required<HubFile>();
  readonly destination = input.required<HubFile>();
  readonly settings = input.required<TripSettings>();

  readonly #prices = inject(PriceService);
  /** The hubs that aren't part of the trip, once downloaded. */
  readonly #others = signal<Partial<Record<HubId, HubFile | 'failed'>>>({});
  #latestLoad = 0;

  protected readonly sellsNow = computed(() => this.settings().sell === 'now');
  protected readonly number = formatNumber;
  protected readonly exact = formatExact;
  protected readonly sourceName = computed(() => HUBS[this.source().hub].name);
  protected readonly destinationName = computed(() => HUBS[this.destination().hub].name);

  protected readonly breakdown = computed(() => {
    const { quantity, sellPrice, averageBuy, sales, cost, salesTax, brokerFee, profit } = this.line();
    const units = formatNumber(quantity);
    const row = (name: string, amount: number, note: string) => ({ name, amount: `${formatExact(amount)} ISK`, note });
    const percent = (part: number) => `${formatNumber((100 * part) / sales)}% of the sale`;
    const feeNote = brokerFee === 100 ? 'The smallest fee for an order' : percent(brokerFee);
    return [
      row('Sale', sales, `${units} at ${formatExact(sellPrice)}${this.sellsNow() ? ' on average' : ''}`),
      row('Purchase', -cost, `${units} at ${formatExact(averageBuy)} on average`),
      row('Sales tax', -salesTax, percent(salesTax)),
      this.sellsNow()
        ? row('Broker fee', 0, 'None when selling to buy orders')
        : row('Broker fee', -brokerFee, feeNote),
      row('Profit', profit, `${formatNumber((100 * profit) / cost)}% return on cost`),
    ];
  });

  protected readonly stock = computed(() =>
    HUB_IDS.map((id) => {
      const isSource = id === this.source().hub;
      const isDestination = id === this.destination().hub;
      const file = isSource ? this.source() : isDestination ? this.destination() : this.#others()[id];
      return {
        id,
        name: HUBS[id].name,
        stock: this.#stockText(file),
        role: isSource ? 'Buy here' : isDestination ? 'Sell here' : '',
      };
    }),
  );

  protected readonly facts = computed(() => {
    const line = this.line();
    const there = this.destination().items[line.item.typeId];
    const cheapest = there?.sell[0]?.[0];
    const facts = [
      { name: 'Sold a day', value: `${formatNumber(there?.soldPerDay ?? 0)} across the region` },
      { name: 'Cheapest now', value: cheapest === undefined ? 'None on sale' : formatIsk(cheapest) },
      { name: 'Usual price', value: formatIsk(there?.usualPrice ?? 0) },
      {
        name: 'Orders updated',
        value: `${there?.updated3h ?? 0} in 3 hours, ${there?.updated24h ?? 0} in 24 hours`,
      },
    ];
    if (this.sellsNow()) return facts;

    const { skills, standings } = this.settings();
    const rate = brokerFeeRate(skills.brokerRelations, standings);
    const change = priceChangeFee(line.sales, line.sales, rate, skills.advancedBrokerRelations);
    return [
      ...facts,
      { name: 'Listed near the cheapest price', value: daysOfSales(line.listedDays) },
      {
        name: 'Expected time to sell',
        value: `${formatDays(line.daysToSell)}${isCrowded(line.listedDays) ? ' if you stay the cheapest' : ''}`,
      },
      { name: 'One price change costs', value: formatIsk(change) },
    ];
  });

  constructor() {
    // Runs again when the trip's prices are replaced, so that all five hubs are equally new.
    effect(() => {
      const onTrip = [this.source().hub, this.destination().hub];
      untracked(() => this.#loadOthers(onTrip));
    });
  }

  /** What is shown for each hub stays in place until its answer arrives. */
  #loadOthers(onTrip: HubId[]): void {
    const load = ++this.#latestLoad;
    for (const id of HUB_IDS.filter((hub) => !onTrip.includes(hub))) {
      const keep = (file: HubFile | 'failed') => {
        if (load === this.#latestLoad) this.#others.update((others) => ({ ...others, [id]: file }));
      };
      this.#prices.hub(id).then(keep, () => keep('failed'));
    }
  }

  #stockText(file: HubFile | 'failed' | undefined): string {
    if (!file) return 'Loading…';
    if (file === 'failed') return "Prices couldn't be loaded";
    const prices = file.items[this.line().item.typeId];
    return formatDays(prices && prices.soldPerDay > 0 ? prices.fairStock / prices.soldPerDay : Infinity);
  }
}
