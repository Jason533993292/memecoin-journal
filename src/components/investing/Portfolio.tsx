import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ArrowRight, Bell, Layers3, Plus, ScanLine } from "lucide-react";
import { assetKey, total, utcDay, valuation, type InvestingBook, type Position } from "@/lib/investing";
import { money, price, signed, tone, units, type Open, type Page } from "./workspace";

export type ViewProps = {
  book: InvestingBook;
  ledger: Position[];
  open: Open;
  navigate: (page: Page, focusId?: string) => void;
};

// Decorative layers stay independent of the financial numbers. Transform only
// the local stack on pointer movement, without re-rendering the portfolio.
export function LedgerArt() {
  return (
    <div
      className="cj-art"
      aria-hidden="true"
      onPointerMove={(event) => {
        if (event.pointerType !== "mouse" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const node = event.currentTarget;
        const rect = node.getBoundingClientRect();
        node.style.setProperty("--tilt", ((event.clientX - rect.left) / rect.width - 0.5) * 16 + "deg");
        node.style.setProperty("--pitch", ((event.clientY - rect.top) / rect.height - 0.5) * 12 + "deg");
      }}
      onPointerLeave={(event) => {
        event.currentTarget.style.removeProperty("--tilt");
        event.currentTarget.style.removeProperty("--pitch");
      }}
    >
      <div className="cj-stack3d">
        <div className="cj-plane cj-under" />
        <div className="cj-plane cj-glass" />
        <div className="cj-plane cj-top">
          <svg viewBox="0 0 100 100" fill="none">
            <path d="M50 12 78 46 50 61 22 46Z" fill="currentColor" opacity=".92" />
            <path d="M50 12V61L22 46Z" fill="currentColor" opacity=".5" />
            <path d="M22 46 50 34 78 46 50 61Z" fill="var(--cj-ink)" opacity=".42" />
            <path d="M22 53 50 69 78 53 50 89Z" fill="currentColor" />
            <path d="M50 69V89L78 53Z" fill="var(--cj-ink)" opacity=".4" />
          </svg>
        </div>
      </div>
    </div>
  );
}

function DueList({ book, ledger, open, navigate }: ViewProps) {
  const today = utcDay();
  const items = (book.swings ?? []).flatMap((swing) => {
    const p = ledger.find((p) => p.swingId === swing.id);
    if (p?.quantity === 0 && !swing.review)
      return [
        {
          id: "close" + swing.id,
          title: "Review closed swing",
          asset: swing.asset,
          date: p.last,
          run: () => open({ kind: "review", swing }),
        },
      ];
    if (p?.quantity !== 0 && swing.reviewDate <= today)
      return [
        {
          id: "swing" + swing.id,
          title: "Check " + swing.setup,
          asset: swing.asset,
          date: swing.reviewDate,
          run: () => navigate("Swings", swing.id),
        },
      ];
    return [];
  });
  for (const plan of book.plans) {
    if (plan.active && plan.nextDate <= today)
      items.push({
        id: "plan" + plan.id,
        title: "Record " + money(plan.budgetUsd) + " purchase",
        asset: plan.asset,
        date: plan.nextDate,
        run: () => open({ kind: "fill", plan }),
      });
  }
  for (const item of book.theses) {
    if (item.reviewDate <= today)
      items.push({
        id: "thesis" + item.id,
        title: "Revisit thesis",
        asset: item.asset,
        date: item.reviewDate,
        run: () => open({ kind: "thesis", item }),
      });
  }
  const [all, setAll] = useState(false);
  return (
    <section className="cj-panel cj-inbox">
      <div className="cj-row" data-cj-guide="queue">
        <h2 className="cj-inline">
          <Bell size={17} /> Review queue
        </h2>
        <span className="cj-badge">{items.length} due</span>
      </div>
      {!items.length ? (
        <>
          <p className="cj-muted">
            You’re caught up. Swing reviews, thesis dates and purchase reminders appear here.
          </p>
          <button className="cj-action" onClick={() => open({ kind: "recurring" })}>
            <Plus /> Add reminder
          </button>
        </>
      ) : (
        <>
          {items
            .sort((a, b) => a.date.localeCompare(b.date))
            .slice(0, all ? undefined : 3)
            .map((item) => (
              <button key={item.id} className="cj-task" onClick={item.run}>
                <span>
                  <b>{item.asset}</b> · {item.title}
                  <small>{item.date}</small>
                </span>
                <ArrowRight size={15} />
              </button>
            ))}
          {items.length > 3 && (
            <button className="cj-link" onClick={() => setAll(!all)}>
              {all ? "Show fewer" : "Show all"}
            </button>
          )}
        </>
      )}
    </section>
  );
}

export default function Portfolio(props: ViewProps) {
  const { book, ledger, open, navigate } = props;
  const [closed, setClosed] = useState(false);
  const held = ledger.filter((p) => p.quantity > 0);
  const basis = total(held.map((p) => p.costUsd));
  const realized = total(ledger.map((p) => p.realizedUsd));
  const marks = book.marks ?? [];
  const quotes = held.flatMap((p) => valuation(p, marks) ?? []);
  const complete = held.length > 0 && quotes.length === held.length;
  const unrealized = complete ? total(quotes.map((q) => q.unrealized)) : null;
  const allocation = [...held].sort((a, b) => b.costUsd - a.costUsd);
  return (
    <>
      <div className="cj-lead">
        <section className="cj-panel cj-hero">
          <LedgerArt />
          <div className="cj-balance" data-cj-guide="basis">
            <p>Open cost basis · USD</p>
            <strong>{money(basis)}</strong>
            <span>
              {held.length} open {held.length === 1 ? "position" : "positions"} · {book.transactions.length}{" "}
              {book.transactions.length === 1 ? "fill" : "fills"}
            </span>
          </div>
          <dl className="cj-stats">
            <div>
              <dt>Realized P&amp;L</dt>
              <dd className={tone(realized)}>{signed(realized)}</dd>
            </div>
            <div>
              <dt>Unrealized est.</dt>
              <dd className={tone(unrealized ?? 0)}>{unrealized !== null ? signed(unrealized) : "—"}</dd>
            </div>
            <div>
              <dt>All fees</dt>
              <dd>{money(total(ledger.map((p) => p.fees)))}</dd>
            </div>
          </dl>
        </section>
        <DueList {...props} />
      </div>
      {!ledger.length && !book.swings?.length && (
        <section className="cj-panel">
          <h2>Choose where to start</h2>
          <div className="cj-starters">
            <button onClick={() => open({ kind: "tour" })}>
              <strong>Walk through a swing</strong>
              <small>Explore a worked example without saving anything.</small>
            </button>
            <button onClick={() => open({ kind: "strategy" })}>
              <strong>Choose a strategy</strong>
              <small>Start with a retest, pullback or range reversal.</small>
            </button>
            <button onClick={() => open({ kind: "thesis" })}>
              <strong>Write an investment thesis</strong>
              <small>Set a horizon and decide when to revisit it.</small>
            </button>
          </div>
        </section>
      )}
      <section className="cj-panel">
        <div className="cj-row">
          <h2 className="cj-inline">
            <Layers3 size={18} /> Positions
          </h2>
          <div className="cj-toggle">
            <button aria-pressed={!closed} onClick={() => setClosed(false)}>
              Open ({held.length})
            </button>
            <button aria-pressed={closed} onClick={() => setClosed(true)}>
              Closed ({ledger.length - held.length})
            </button>
          </div>
        </div>
        {!closed && !!held.length && (
          <div>
            <div className="cj-row cj-muted">
              <span>Allocation by remaining cost</span>
              <span>
                {quotes.length} of {held.length} priced manually
              </span>
            </div>
            <div className="cj-allocation" aria-hidden="true">
              {allocation.map((p, index) => (
                <span key={index} style={{ flexGrow: p.costUsd / basis }} />
              ))}
            </div>
            <p className="cj-muted">
              {complete
                ? "Estimated value " +
                  money(total(quotes.map((q) => q.value))) +
                  " using the prices and dates below."
                : "Add a price dated on or after the last fill for each position to estimate the portfolio result."}{" "}
              Prices are manual and may be stale.
            </p>
          </div>
        )}
        {(closed ? ledger.filter((p) => !p.quantity) : allocation).map((p, index) => {
          const swing = book.swings?.find((s) => s.id === p.swingId);
          const quote = valuation(p, marks);
          const mark = marks.find((m) => assetKey(m) === assetKey(p));
          return (
            <article className="cj-position" key={p.swingId ?? assetKey(p)}>
              <div>
                <h3 className="cj-inline">
                  {!closed && <i className={"cj-swatch cj-hue" + (index % 5)} />}
                  {p.asset}
                  <span className="cj-badge">{swing ? swing.setup : "Spot"}</span>
                </h3>
                <small>
                  {p.network} ·{" "}
                  {closed
                    ? "Closed " + p.last
                    : units(p.quantityText) + " held · " + ((p.costUsd / basis) * 100).toFixed(1) + "%"}
                </small>
              </div>
              <dl className="cj-stats">
                <div>
                  <dt>{closed ? "Units sold" : "Avg. cost"}</dt>
                  <dd>{p.average === null ? units(p.sold) : price(p.average)}</dd>
                </div>
                <div>
                  <dt>{closed ? "Fees" : "Cost basis"}</dt>
                  <dd>{money(closed ? p.fees : p.costUsd)}</dd>
                </div>
                <div>
                  <dt>Realized</dt>
                  <dd className={tone(p.realizedUsd)}>{signed(p.realizedUsd)}</dd>
                </div>
              </dl>
              <div className="cj-actions">
                {!closed && (
                  <>
                    {swing && (
                      <button className="cj-link" onClick={() => navigate("Swings", swing.id)}>
                        View plan
                      </button>
                    )}
                    <button
                      className="cj-action"
                      data-cj-guide="price"
                      onClick={() => open({ kind: "price", position: p, item: mark })}
                    >
                      <ScanLine />
                      {mark ? "Update price" : "Add price"}
                    </button>
                    <button
                      className="cj-action"
                      onClick={() => open({ kind: "fill", position: p, swing, side: "buy" })}
                    >
                      <ArrowDownLeft />
                      Buy
                    </button>
                    <button
                      className="cj-action"
                      onClick={() => open({ kind: "fill", position: p, swing, side: "sell" })}
                    >
                      <ArrowUpRight />
                      Sell
                    </button>
                  </>
                )}
                {closed && (
                  <button
                    className="cj-action"
                    onClick={() => navigate(swing ? "Swings" : "Transactions", swing?.id)}
                  >
                    View {swing ? "swings" : "transactions"}
                    <ArrowRight />
                  </button>
                )}
              </div>
              {!closed && mark && (
                <div className="cj-mark cj-inline">
                  {quote ? (
                    <>
                      <span>
                        {price(quote.price)} on {quote.date} · Value {money(quote.value)}
                      </span>
                      <span className={tone(quote.unrealized)}>Unrealized {signed(quote.unrealized)}</span>
                    </>
                  ) : (
                    <span>Price from {mark.date} is outdated. Update it to see an estimate.</span>
                  )}
                  <button
                    className="cj-link"
                    onClick={() =>
                      open({
                        kind: "remove",
                        list: "marks",
                        id: mark.id,
                        label: p.asset + " price on " + p.network,
                      })
                    }
                  >
                    Remove price
                  </button>
                </div>
              )}
            </article>
          );
        })}
        {(closed ? ledger.length === held.length : !held.length) && (
          <div className="cj-empty">
            <h3>{closed ? "No closed positions" : "Start with a completed buy"}</h3>
            <p>
              {closed
                ? "Fully sold holdings appear here."
                : "A plan stays separate from your portfolio until you log an actual purchase."}
            </p>
            {!closed && (
              <button className="cj-action" onClick={() => open({ kind: "fill" })}>
                <Plus /> Record a buy
              </button>
            )}
          </div>
        )}
        {marks.some((mark) => !held.some((p) => assetKey(mark) === assetKey(p))) && (
          <details>
            <summary>Prices without open holdings</summary>
            {marks
              .filter((mark) => !held.some((p) => assetKey(mark) === assetKey(p)))
              .map((mark) => (
                <div key={mark.id} className="cj-row">
                  <small>
                    {mark.asset} · {mark.network} · {price(mark.priceUsd)} on {mark.date}
                  </small>
                  <button
                    className="cj-link"
                    onClick={() =>
                      open({
                        kind: "remove",
                        list: "marks",
                        id: mark.id,
                        label: mark.asset + " price on " + mark.network,
                      })
                    }
                  >
                    Remove {mark.asset} price
                  </button>
                </div>
              ))}
          </details>
        )}
        <small>
          Average cost includes buy fees. A sale realizes only the cost of the units sold. Long-term holdings
          and individual swings are accounted for separately.
        </small>
      </section>
    </>
  );
}
