import { useState } from "react";
import { ArrowRight, BookOpenCheck, Check, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import {
  fillAmount,
  performance,
  riskMetrics,
  utcDay,
  valuation,
  type InvestmentTransaction,
  type Swing,
} from "@/lib/investing";
import { Execution, TradeDetail } from "./Editors";
import type { ViewProps } from "./Portfolio";
import { money, price, signed, status, tone, units, type Open } from "./workspace";

export function FillRow({ item, swing, open }: { item: InvestmentTransaction; swing?: Swing; open: Open }) {
  const net = fillAmount(item);
  return (
    <article className="cj-fill" data-cj-guide={item.side === "sell" ? "sale" : undefined}>
      <div>
        <h3 className="cj-inline">
          <span className="cj-badge">{item.side === "buy" ? "Buy" : "Sell"}</span>
          {units(item.quantity)} {item.asset}
        </h3>
        <small>
          {item.date} · {item.network} · {swing?.setup ?? "Spot"}
        </small>
      </div>
      <div>
        <b>
          {money(net)} {item.side === "buy" ? "cost" : "proceeds"}
        </b>
        <small>
          {price(item.priceUsd)} per unit · {money(item.feeUsd)} fees
        </small>
      </div>
      {swing?.review ? (
        <span className="cj-badge" title="Remove the review in Swings to correct fills">
          Reviewed · Locked
        </span>
      ) : (
        <div className="cj-actions">
          <button className="cj-action" onClick={() => open({ kind: "fill", item, swing })}>
            <Pencil />
            Edit
          </button>
          <button
            className="cj-action"
            aria-label={"Delete " + item.asset + " " + item.side}
            onClick={() =>
              open({
                kind: "remove",
                list: "transactions",
                id: item.id,
                label: item.asset + " " + item.side + " on " + item.date,
              })
            }
          >
            <Trash2 />
          </button>
        </div>
      )}
      {item.note && <p className="cj-note">{item.note}</p>}
    </article>
  );
}

export function Swings({ book, ledger, open, focusId }: ViewProps & { focusId?: string }) {
  const [filter, setFilter] = useState("All");
  const [query, setQuery] = useState("");
  const swings = [...(book.swings ?? [])].reverse();
  const positions = new Map(ledger.map((p) => [p.swingId, p]));
  const rows = swings
    .filter((s) => {
      const stage = status(positions.get(s.id));
      return (
        (filter === "All" || stage === filter || (filter === "Open" && stage === "Partial exit")) &&
        [s.asset, s.network, s.setup, s.timeframe].some((field) =>
          field.toLowerCase().includes(query.trim().toLowerCase()),
        )
      );
    })
    .sort((a, b) => Number(b.id === focusId) - Number(a.id === focusId));
  return (
    <>
      {!!swings.length && (
        <div className="cj-row">
          <div className="cj-toggle">
            {["All", "Planned", "Open", "Closed"].map((value) => (
              <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>
                {value}
              </button>
            ))}
          </div>
          <input
            type="search"
            aria-label="Search swing plans"
            placeholder="Asset, setup or timeframe"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}
      {!rows.length && (
        <div className="cj-panel cj-empty">
          <h2>{swings.length ? "No matching swings" : "Plan the trade before the first fill"}</h2>
          <p>
            {swings.length
              ? "Try another setup or status."
              : "Write down your entry, stop and target. Add real fills as they happen, then review the result."}
          </p>
          {swings.length ? (
            <button
              className="cj-action"
              onClick={() => {
                setFilter("All");
                setQuery("");
              }}
            >
              Clear filters
            </button>
          ) : (
            <button className="cj-action" onClick={() => open({ kind: "swing" })}>
              <Plus />
              Create first plan
            </button>
          )}
        </div>
      )}
      {rows.map((swing) => {
        const p = positions.get(swing.id);
        const closed = p?.quantity === 0;
        const metrics = riskMetrics(swing)!;
        const quote = p && valuation(p, book.marks ?? []);
        const fills = book.transactions
          .filter((t) => t.swingId === swing.id)
          .sort((a, b) => a.date.localeCompare(b.date));
        return (
          <article className="cj-panel" key={swing.id}>
            <div className="cj-row">
              <div>
                <h2 className="cj-inline">
                  {swing.asset} · {swing.setup}
                  <span className="cj-badge">{status(p)}</span>
                </h2>
                <small>
                  {swing.network} · {swing.timeframe} ·{" "}
                  {closed ? "Closed " + p.last : "Review " + swing.reviewDate}
                  {!closed && swing.reviewDate <= utcDay() && " · Due"}
                </small>
              </div>
              <div className="cj-actions">
                {!p && (
                  <>
                    <button className="cj-action" onClick={() => open({ kind: "swing", item: swing })}>
                      <Pencil />
                      Edit plan
                    </button>
                    <button
                      className="cj-action"
                      aria-label={"Delete " + swing.asset + " plan"}
                      onClick={() =>
                        open({ kind: "remove", list: "swings", id: swing.id, label: swing.setup + " plan" })
                      }
                    >
                      <Trash2 />
                    </button>
                  </>
                )}
                {!closed && (
                  <button
                    className="cj-action"
                    data-cj-guide="entry"
                    onClick={() => open({ kind: "fill", swing, side: "buy" })}
                  >
                    <Plus />
                    {p ? "Add buy" : "Log entry"}
                  </button>
                )}
                {p && !closed && (
                  <button
                    className="cj-primary"
                    data-cj-guide="exit"
                    onClick={() => open({ kind: "fill", swing, side: "sell" })}
                  >
                    Log exit
                    <ArrowRight />
                  </button>
                )}
                {closed && (
                  <button
                    className="cj-action"
                    data-cj-guide="review"
                    onClick={() => open({ kind: "review", swing })}
                  >
                    <BookOpenCheck />
                    {swing.review ? "Edit review" : "Review swing"}
                  </button>
                )}
              </div>
            </div>
            <dl className="cj-stats cj-wide">
              <div>
                <dt>{p ? "Units held" : "Planned units"}</dt>
                <dd>{units(p?.quantityText ?? swing.quantity)}</dd>
              </div>
              <div>
                <dt>Planned risk</dt>
                <dd>{money(metrics.risk)}</dd>
              </div>
              <div>
                <dt>Target reward</dt>
                <dd>{metrics.multiple.toFixed(2)}R</dd>
              </div>
              <div>
                <dt>Net realized</dt>
                <dd className={tone(p?.realizedUsd ?? 0)}>{p?.sold ? signed(p.realizedUsd) : "—"}</dd>
              </div>
              <div>
                <dt>Realized / risk</dt>
                <dd>{p?.sold ? (p.realizedUsd / metrics.risk).toFixed(2) + "R" : "—"}</dd>
              </div>
            </dl>
            {p && (
              <small>
                {units(p.bought)} bought · {units(p.sold)} sold · {money(p.fees)} fees
                {p.bought > swing.quantity && " · Above planned quantity"}
              </small>
            )}
            {!closed && (
              <div className="cj-row cj-price-levels" data-cj-guide="levels">
                <div className="cj-inline">
                  <span>
                    Stop <b>{price(swing.stop)}</b>
                  </span>
                  <span>
                    Entry <b>{price(swing.entry)}</b>
                  </span>
                  <span>
                    Target <b>{price(swing.target)}</b>
                  </span>
                </div>
                {quote && (
                  <span>
                    Manual price · {price(quote.price)} on {quote.date}
                    {quote.price <= swing.stop
                      ? " · At or below stop"
                      : quote.price >= swing.target
                        ? " · At or above target"
                        : ""}
                  </span>
                )}
              </div>
            )}
            <details open={focusId === swing.id || undefined}>
              <summary>
                Plan &amp; fills ({fills.length}) <ChevronDown size={16} />
              </summary>
              <TradeDetail swing={swing} showLevels={closed} />
              {p && <Execution swing={swing} position={p} />}
              {p && !closed && (
                <button className="cj-action" onClick={() => open({ kind: "reschedule", swing })}>
                  Change review date
                </button>
              )}
              {fills.map((item) => (
                <FillRow key={item.id} item={item} swing={swing} open={open} />
              ))}
            </details>
            {swing.review && (
              <section className="cj-callout">
                <div className="cj-row">
                  <strong>Take again? {swing.review.wouldRepeat}</strong>
                  <button className="cj-link" onClick={() => open({ kind: "removeReview", swing })}>
                    Remove review
                  </button>
                </div>
                <p>Exit · {swing.review.exitReason}</p>
                <p>Lesson · {swing.review.lesson}</p>
                <small>Reviewed {swing.review.reviewedOn}. Remove the review to correct a fill.</small>
              </section>
            )}
          </article>
        );
      })}
    </>
  );
}

export function Strategies({ book, ledger, open }: ViewProps) {
  if (!book.strategies?.length)
    return (
      <div className="cj-panel cj-empty">
        <h2>Turn a setup into a repeatable checklist</h2>
        <p>
          Start with a breakout retest, trend pullback or range reversal template, or write your own
          conditions.
        </p>
        <button className="cj-action" onClick={() => open({ kind: "strategy" })}>
          <Plus />
          Build first strategy
        </button>
      </div>
    );
  return (
    <div className="cj-cards">
      {book.strategies.map((item) => {
        const plans = (book.swings ?? []).filter((s) => s.strategyId === item.id);
        const results = performance(plans, ledger);
        return (
          <article key={item.id} className="cj-panel">
            <div className="cj-row">
              <h2>{item.name}</h2>
              <span className="cj-badge">{item.timeframe}</span>
            </div>
            <ul className="cj-rules" data-cj-guide="rules">
              {item.rules.map((rule, i) => (
                <li className="cj-inline" key={i}>
                  <Check size={16} />
                  {rule}
                </li>
              ))}
            </ul>
            <p className="cj-note">
              <b>Exit rule</b> · {item.exitRule}
            </p>
            <dl className="cj-stats">
              <div>
                <dt>Plans</dt>
                <dd>{plans.length}</dd>
              </div>
              <div>
                <dt>Closed</dt>
                <dd>{results.count}</dd>
              </div>
              <div>
                <dt>Closed P&amp;L</dt>
                <dd className={tone(results.net)}>{results.count ? signed(results.net) : "—"}</dd>
              </div>
            </dl>
            <div className="cj-actions">
              <button className="cj-action" onClick={() => open({ kind: "swing", strategy: item })}>
                Use strategy
                <ArrowRight />
              </button>
              <button className="cj-action" onClick={() => open({ kind: "strategy", item })}>
                <Pencil />
                Edit
              </button>
              {!plans.length && (
                <button
                  className="cj-action"
                  aria-label={"Delete " + item.name}
                  onClick={() => open({ kind: "remove", list: "strategies", id: item.id, label: item.name })}
                >
                  <Trash2 />
                </button>
              )}
            </div>
            {!!plans.length && <small>Linked strategies stay available for historical reviews.</small>}
          </article>
        );
      })}
    </div>
  );
}
