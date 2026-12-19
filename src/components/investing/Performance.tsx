import { useState } from "react";
import { ArrowLeft, ArrowRight, ChartNoAxesCombined } from "lucide-react";
import { performance, riskMetrics, total, type Position, type Swing } from "@/lib/investing";
import type { ViewProps } from "./Portfolio";
import { money, signed, tone } from "./workspace";

type Close = { swing: Swing; position: Position };
function Curve({ rows, navigate }: { rows: Close[]; navigate: ViewProps["navigate"] }) {
  const [selected, setSelected] = useState(rows.length - 1);
  const cumulative = [0];
  for (const row of rows)
    cumulative.push(total([cumulative[cumulative.length - 1], row.position.realizedUsd]));
  const min = Math.min(...cumulative),
    max = Math.max(...cumulative);
  const y = (n: number) => (max === min ? 80 : 148 - ((n - min) / (max - min)) * 136);
  const x = (n: number) => 8 + (n / rows.length) * 484;
  const index = Math.min(selected, rows.length - 1);
  const { swing, position } = rows[index];
  const pnl = cumulative[index + 1];
  const series = cumulative.map((v, i) => (i ? "L" : "M") + x(i) + " " + y(v)).join(" ");
  function inspect(clientX: number, svg: SVGSVGElement) {
    const rect = svg.getBoundingClientRect();
    const relative = (((clientX - rect.left) * 500) / rect.width - 8) / 484;
    setSelected(Math.max(0, Math.min(rows.length - 1, Math.round(relative * rows.length) - 1)));
  }
  return (
    <section className="cj-panel">
      <div className="cj-row">
        <h2 className="cj-inline">
          <ChartNoAxesCombined size={18} /> Closed swings
        </h2>
        <span className="cj-muted">Cumulative · USD</span>
      </div>
      <div className="cj-row" aria-live="polite">
        <strong className={"cj-total " + tone(pnl)}>{signed(pnl)}</strong>
        <span>
          {position.last} · {swing.asset} · {signed(position.realizedUsd)}
        </span>
      </div>
      <svg
        className="cj-curve"
        viewBox="0 0 500 160"
        preserveAspectRatio="none"
        role="img"
        onPointerMove={(event) => {
          if (event.pointerType === "mouse") inspect(event.clientX, event.currentTarget);
        }}
        onPointerDown={(event) => inspect(event.clientX, event.currentTarget)}
        aria-label={`Cumulative closed swing results from zero to ${signed(cumulative[rows.length])} across ${rows.length} swings`}
      >
        <path d={`M8 ${y(0)} H492`} stroke="var(--ui-muted)" strokeDasharray="4 5" />
        <g className="cj-trace">
          <path d={series + " L492 " + y(0) + " Z"} fill="currentColor" opacity=".09" />
          <path
            d={series}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <path d={`M${x(index + 1)} 0V160`} stroke="currentColor" opacity=".6" strokeDasharray="3 3" />
          <path
            d={`M${x(index + 1)} ${y(pnl)}h0`}
            stroke="currentColor"
            strokeWidth="10"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      </svg>
      <div className="cj-row cj-muted">
        <span>{rows[0].position.last}</span>
        <span>{rows[rows.length - 1].position.last}</span>
      </div>
      {rows.length > 1 && (
        <input
          className="cj-scrub"
          type="range"
          min={1}
          max={rows.length}
          step={1}
          value={index + 1}
          aria-label="Inspect closed swing"
          aria-valuetext={position.last + " · " + swing.asset + " · " + signed(pnl) + " cumulative"}
          onChange={(event) => setSelected(Number(event.target.value) - 1)}
        />
      )}
      <div className="cj-row">
        <div className="cj-inline">
          <button
            className="cj-action"
            aria-label="Previous swing"
            disabled={index === 0}
            onClick={() => setSelected(index - 1)}
          >
            <ArrowLeft />
          </button>
          <span>
            {index + 1} / {rows.length}
          </span>
          <button
            className="cj-action"
            aria-label="Next swing"
            disabled={index === rows.length - 1}
            onClick={() => setSelected(index + 1)}
          >
            <ArrowRight />
          </button>
        </div>
        <button className="cj-link" onClick={() => navigate("Swings", swing.id)}>
          View {swing.asset} swing
        </button>
      </div>
    </section>
  );
}

export default function Performance({ book, ledger, navigate, open }: ViewProps) {
  const [filter, setFilter] = useState("");
  const all = book.swings ?? [];
  const swings = all.filter((s) => !filter || s.strategyId === filter);
  const results = performance(swings, ledger);
  const order = new Map<string, number>();
  book.transactions.forEach((t, index) => {
    if (t.swingId && t.side === "sell") order.set(t.swingId, index);
  });
  const rows = swings
    .flatMap((swing) => {
      const position = ledger.find((p) => p.swingId === swing.id);
      return position && !position.quantity ? [{ swing, position }] : [];
    })
    .sort(
      (a, b) =>
        a.position.last.localeCompare(b.position.last) ||
        (order.get(a.swing.id) ?? 0) - (order.get(b.swing.id) ?? 0),
    );
  const reviews = rows.filter((r) => r.swing.review);
  const wins = results.count ? ((100 * results.wins) / results.count).toFixed(1) + "%" : "—";
  const groups = new Map<string, { name: string; swings: Swing[] }>();
  for (const { swing } of rows) {
    const key = swing.strategyId ? "saved-" + swing.strategyId : "independent-" + swing.setup.toLowerCase();
    const group = groups.get(key) ?? {
      name: book.strategies?.find((item) => item.id === swing.strategyId)?.name ?? swing.setup,
      swings: [],
    };
    group.swings.push(swing);
    groups.set(key, group);
  }
  const days = rows.reduce(
    (sum, r) => sum + (Date.parse(r.position.last) - Date.parse(r.position.opened)) / 86400000,
    0,
  );
  return (
    <>
      <div className="cj-row">
        <p className="cj-muted">Completed swings only · Fees included · Dates in UTC</p>
        {!!book.strategies?.length && (
          <select
            aria-label="Filter performance by strategy"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="">All setups</option>
            {book.strategies.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {!results.count ? (
        <div className="cj-panel cj-empty">
          <h2>No completed swings here yet</h2>
          <p>
            Once all units in a swing are sold, its result appears here. Partial exits are included in
            Overview.
          </p>
          <button className="cj-action" onClick={() => navigate("Swings")}>
            Open swings
          </button>
        </div>
      ) : (
        <>
          <dl className="cj-panel cj-stats cj-wide" data-cj-guide="results">
            <div>
              <dt>Realized net</dt>
              <dd className={tone(results.net)}>{signed(results.net)}</dd>
            </div>
            <div>
              <dt>Win rate</dt>
              <dd>
                {wins}
                <small>
                  {results.wins} of {results.count}
                </small>
              </dd>
            </div>
            <div>
              <dt>Mean result</dt>
              <dd>{results.meanR?.toFixed(2)}R</dd>
            </div>
            <div>
              <dt>Average hold</dt>
              <dd>{(days / results.count).toFixed(1)} days</dd>
            </div>
            <div>
              <dt>Fees paid</dt>
              <dd>{money(total(rows.map((r) => r.position.fees)))}</dd>
            </div>
          </dl>
          <div className="cj-lead">
            <Curve rows={rows} key={filter} navigate={navigate} />
            <section className="cj-panel">
              <h2>Decision review</h2>
              <div className="cj-metric">
                <span>Would take again</span>
                <strong>
                  {reviews.length
                    ? reviews.filter((r) => r.swing.review?.wouldRepeat === "yes").length +
                      " / " +
                      reviews.length
                    : "No reviews yet"}
                </strong>
              </div>
              {rows.find((r) => !r.swing.review) && (
                <button
                  className="cj-action"
                  onClick={() => open({ kind: "review", swing: rows.find((r) => !r.swing.review)!.swing })}
                >
                  Review next swing
                  <ArrowRight />
                </button>
              )}
              <p className="cj-muted">
                One R is your planned quantity × (entry − stop). The actual result includes fees and can
                exceed planned risk. Hold time uses calendar days.
              </p>
              {results.count < 20 && (
                <p className="cj-callout">
                  Small sample · Fewer than 20 closed swings. Treat these numbers as a record of past
                  decisions.
                </p>
              )}
            </section>
          </div>
          {groups.size > 1 && (
            <section className="cj-panel">
              <h2>Compare setups</h2>
              <p className="cj-muted">
                Saved strategies keep their history across renames. Independent setups are grouped by name.
                Counts below 20 are small samples.
              </p>
              {[...groups.entries()].map(([key, group]) => {
                const metrics = performance(group.swings, ledger);
                const checked = group.swings.filter((s) => s.checks.length);
                const followed = checked.filter((s) => s.checks.every((c) => c.done));
                return (
                  <div key={key} className="cj-fill cj-compare">
                    <div>
                      <h3>{group.name}</h3>
                      <small>
                        {metrics.count} closed · {metrics.wins} won
                        {metrics.count < 20 ? " · Small sample" : ""}
                      </small>
                    </div>
                    <div>
                      <strong className={tone(metrics.net)}>{signed(metrics.net)}</strong>
                      <small>Mean {metrics.meanR?.toFixed(2)}R</small>
                    </div>
                    <div>
                      <strong>{checked.length ? followed.length + " / " + checked.length : "—"}</strong>
                      <small>All entry checks met</small>
                    </div>
                  </div>
                );
              })}
            </section>
          )}
          <section className="cj-panel">
            <h2>Plan versus outcome</h2>
            {[...rows].reverse().map(({ swing, position: p }) => (
              <article key={swing.id} className="cj-fill">
                <div>
                  <h3>
                    {swing.asset} · {swing.setup}
                  </h3>
                  <small>
                    {p.opened} – {p.last}
                  </small>
                </div>
                <div>
                  <b className={tone(p.realizedUsd)}>
                    {signed(p.realizedUsd)} · {(p.realizedUsd / riskMetrics(swing)!.risk).toFixed(2)}R
                  </b>
                  <small>
                    {swing.checks.length
                      ? swing.checks.filter((c) => c.done).length +
                        " of " +
                        swing.checks.length +
                        " entry checks"
                      : "No checklist"}
                  </small>
                </div>
                <button className="cj-action" onClick={() => navigate("Swings", swing.id)}>
                  Inspect plan
                </button>
                {swing.review && <p className="cj-note">{swing.review.lesson}</p>}
              </article>
            ))}
          </section>
        </>
      )}
    </>
  );
}
