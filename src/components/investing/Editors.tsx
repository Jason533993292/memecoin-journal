import { useState, type ReactNode } from "react";
import { ArrowRight, Check, LockKeyhole } from "lucide-react";
import {
  buildLedger,
  fillAmount,
  nextDue,
  parseQuantity,
  previewSale,
  riskMetrics,
  sizeFromRisk,
  utcDay,
  type InvestingBook,
  type Position,
  type Swing,
  type Strategy,
} from "@/lib/investing";
import { decimalInput, money, price as unitPrice, signed, units, type Editor } from "./workspace";

function Field({
  name,
  label,
  value,
  kind = "text",
  optional,
  fixed,
  max,
  min,
  limit,
  placeholder,
  onValue,
}: {
  name: string;
  label: string;
  value?: string | number;
  kind?: "text" | "number" | "date" | "area";
  optional?: boolean;
  fixed?: boolean;
  max?: string;
  min?: string;
  limit?: number;
  placeholder?: string;
  onValue?: (value: string) => void;
}) {
  const options = {
    name,
    defaultValue: value,
    required: !optional,
    readOnly: fixed,
    maxLength: limit ?? 2000,
    placeholder,
  };
  return (
    <label className="cj-field">
      <span>
        {label}
        {optional && <small> · Optional</small>}
      </span>
      {kind === "area" ? (
        <textarea {...options} rows={3} />
      ) : (
        <input
          {...options}
          type={kind === "date" ? "date" : "text"}
          inputMode={kind === "number" ? "decimal" : undefined}
          autoComplete="off"
          max={max}
          min={min}
          onChange={(event) => onValue?.(event.target.value)}
        />
      )}
    </label>
  );
}

function AssetFields({
  item,
  fixed,
  changeAsset,
  changeNetwork,
}: {
  item?: { asset: string; network: string };
  fixed?: boolean;
  changeAsset?: (v: string) => void;
  changeNetwork?: (v: string) => void;
}) {
  return (
    <div className="cj-grid">
      <Field
        name="asset"
        value={item?.asset}
        onValue={changeAsset}
        label="Asset code"
        placeholder="BTC"
        limit={80}
        fixed={fixed}
      />
      <Field
        name="network"
        value={item?.network}
        onValue={changeNetwork}
        label="Network"
        placeholder="Bitcoin"
        limit={80}
        fixed={fixed}
      />
    </div>
  );
}

function parsePreview(raw: string) {
  try {
    return decimalInput(raw);
  } catch {
    return NaN;
  }
}

function FillFields({ editor, book }: { editor: Extract<Editor, { kind: "fill" }>; book: InvestingBook }) {
  const { item, plan } = editor;
  const swing = editor.swing ?? book.swings?.find((s) => s.id === item?.swingId);
  const position =
    editor.position ??
    (swing ? buildLedger(book.transactions).find((p) => p.swingId === swing.id) : undefined);
  const [side, setSide] = useState(item?.side ?? editor.side ?? "buy");
  const [quantity, setQuantity] = useState(
    String(item?.quantity ?? (side === "sell" ? position?.quantityText : undefined) ?? ""),
  );
  const [price, setPrice] = useState(String(item?.priceUsd ?? ""));
  const [fee, setFee] = useState(String(item?.feeUsd ?? 0));
  const [day, setDay] = useState(item?.date ?? utcDay());
  const [asset, setAsset] = useState(item?.asset ?? plan?.asset ?? swing?.asset ?? position?.asset ?? "");
  const [network, setNetwork] = useState(
    item?.network ?? plan?.network ?? swing?.network ?? position?.network ?? "",
  );
  let q;
  try {
    q = parseQuantity(quantity);
  } catch {
    q = undefined;
  }
  const p = parsePreview(price),
    f = parsePreview(fee);
  const preview =
    q !== undefined && p > 0 && f >= 0 && p <= 1e15 && f <= 1e15
      ? {
          id: item?.id ?? "",
          side,
          quantity: q,
          priceUsd: p,
          feeUsd: f,
          asset: asset.trim().toUpperCase(),
          network: network.trim(),
          date: day,
          swingId: swing?.id,
          note: "",
        }
      : null;
  const sale =
    preview?.side === "sell" && preview.asset && preview.network && day
      ? previewSale(book.transactions, preview)
      : undefined;
  return (
    <>
      {plan && (
        <p className="cj-callout">
          Budget {money(plan.budgetUsd)}. Enter the actual purchase. Saving this buy advances the reminder to{" "}
          {nextDue(plan)}.
        </p>
      )}
      {swing && (
        <p className="cj-callout">
          Swing · {swing.setup} · Planned {units(swing.quantity)} at {unitPrice(swing.entry)}. Enter the
          executed amounts below.
        </p>
      )}
      {!swing && !plan && (
        <p className="cj-muted">Spot holdings only. Record a swing fill from its plan in Swings.</p>
      )}
      <AssetFields
        item={item ?? plan ?? swing ?? position}
        fixed={!!plan || !!swing || !!position}
        changeAsset={setAsset}
        changeNetwork={setNetwork}
      />
      <div className="cj-grid">
        <label className="cj-field">
          Action
          <select name="side" value={side} onChange={(e) => setSide(e.target.value as "buy" | "sell")}>
            {editor.side !== "sell" && <option value="buy">Buy</option>}
            {!plan && editor.side !== "buy" && <option value="sell">Sell</option>}
          </select>
        </label>
        <Field
          name="date"
          label="Execution date (UTC)"
          kind="date"
          max={utcDay()}
          value={item?.date ?? utcDay()}
          onValue={setDay}
        />
        <Field
          name="quantity"
          label="Asset quantity"
          kind="number"
          value={quantity}
          onValue={setQuantity}
          placeholder="0.00"
        />
        <Field
          name="priceUsd"
          label="Unit price (USD)"
          kind="number"
          value={price}
          onValue={setPrice}
          placeholder="0.00"
        />
        <Field name="feeUsd" label="Fees (USD)" kind="number" value={fee} onValue={setFee} />
        <div className="cj-metric">
          <span>{side === "sell" ? "Net proceeds" : "Total cost"}</span>
          <strong>{preview ? money(fillAmount(preview)) : "—"}</strong>
        </div>
      </div>
      {position && !item && (
        <p className="cj-muted">
          Held · {units(position.quantityText)} {position.asset}
        </p>
      )}
      {sale && (
        <p className="cj-callout" role="status">
          Estimated realized result {signed(sale.result)} · Before this sale {units(sale.held)} units
        </p>
      )}
      {sale === null && (
        <p className="cj-problem">
          Sale exceeds holdings on this date. Check earlier fills, the asset and network.
        </p>
      )}
      <Field
        name="note"
        label="Reason for this trade"
        kind="area"
        optional
        value={item?.note}
        placeholder="What changed?"
      />
      <p className="cj-muted">
        Record fills in execution order within each UTC day. Use a period or comma for decimals, without
        thousands separators.
      </p>
    </>
  );
}

const templates = [
  {
    name: "Breakout retest",
    timeframe: "4H",
    rules: ["Record the prior range high", "Confirm the close outside the range", "Describe the retest"],
    exitRule: "Record the price level that invalidates the breakout.",
  },
  {
    name: "Trend pullback",
    timeframe: "1D",
    rules: ["Define the trend", "Mark the pullback zone", "Write down the confirmation signal"],
    exitRule: "Define where the trend thesis fails and how to scale out.",
  },
  {
    name: "Range reversal",
    timeframe: "1H",
    rules: ["Mark the range boundaries", "Confirm rejection", "Note the next resistance level"],
    exitRule: "Record the failed range condition and first planned exit.",
  },
];

function StrategyFields({ item }: { item?: Strategy }) {
  const [template, setTemplate] = useState(-1);
  const source = item ?? templates[template];
  return (
    <>
      {!item && (
        <label className="cj-field">
          Starting template
          <select value={template} onChange={(e) => setTemplate(Number(e.target.value))}>
            <option value={-1}>Write my own</option>
            {templates.map((t, index) => (
              <option value={index} key={t.name}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="cj-stack" key={template}>
        <div className="cj-grid">
          <Field name="name" label="Strategy name" value={source?.name} limit={80} />
          <Field
            name="timeframe"
            label="Chart timeframe"
            placeholder="4H, daily, weekly…"
            value={source?.timeframe}
            limit={80}
          />
        </div>
        <Field
          name="rules"
          label="Entry checklist · One condition per line"
          kind="area"
          value={source?.rules.join("\n")}
          limit={3011}
        />
        <Field name="exitRule" label="Exit rule" kind="area" value={source?.exitRule} />
      </div>
      <p className="cj-muted">
        Use up to 12 conditions. Saved swing plans keep the original rules when this strategy changes.
      </p>
    </>
  );
}

export function RiskBar({ risk, reward }: { risk: number; reward: number }) {
  const part = (100 * risk) / (risk + reward);
  return (
    <div className="cj-risk" aria-hidden="true">
      <i style={{ width: part + "%" }} />
      <span style={{ left: part + "%" }} />
    </div>
  );
}

function Levels({ item }: { item?: Swing }) {
  const [levels, setLevels] = useState({
    entry: item?.entry ?? 0,
    target: item?.target ?? 0,
    stop: item?.stop ?? 0,
    quantity: item?.quantity ?? 0,
  });
  const [budget, setBudget] = useState("");
  const [suggested, setSuggested] = useState({ key: 0, quantity: item?.quantity });
  const calculated = sizeFromRisk(levels.entry, levels.stop, parsePreview(budget));
  const result = riskMetrics(levels);
  return (
    <>
      <div className="cj-grid">
        {(
          [
            ["entry", "Planned entry (USD)"],
            ["quantity", "Planned quantity"],
            ["stop", "Stop (USD)"],
            ["target", "Target (USD)"],
          ] as const
        ).map(([key, label]) => (
          <Field
            key={key === "quantity" ? "size" + suggested.key : key}
            name={key}
            label={label}
            kind="number"
            placeholder="0.00"
            value={key === "quantity" ? suggested.quantity : item?.[key]}
            onValue={(raw) => setLevels((old) => ({ ...old, [key]: parsePreview(raw) }))}
          />
        ))}
      </div>
      <details className="cj-sizing">
        <summary>Size from a risk amount</summary>
        <div className="cj-grid">
          <Field
            name="budget"
            label="Price risk (USD)"
            optional
            kind="number"
            value={budget}
            onValue={setBudget}
            placeholder="10.00"
          />
          <div className="cj-metric">
            <span>Calculated quantity</span>
            <strong>{calculated === null ? "—" : units(calculated)}</strong>
          </div>
        </div>
        <small>Risk amount ÷ (entry − stop). Rounded down before fees. Actual execution can differ.</small>
        <button
          type="button"
          className="cj-action"
          disabled={calculated === null}
          onClick={() => {
            if (calculated === null) return;
            setSuggested({ key: suggested.key + 1, quantity: calculated });
            setLevels((old) => ({ ...old, quantity: calculated }));
          }}
        >
          Use quantity
        </button>
      </details>
      {result ? (
        <div className="cj-callout" role="status">
          <RiskBar risk={result.risk} reward={result.reward} />
          <div className="cj-row">
            <strong>Planned risk {money(result.risk)}</strong>
            <span>
              Reward {money(result.reward)} · {result.multiple.toFixed(2)}R
            </span>
          </div>
          <small>
            Planned cost {money(result.cost)} · Excludes fees and slippage. A stop cannot guarantee an exit
            price.
          </small>
        </div>
      ) : (
        <p className="cj-muted">
          Spot long · Set the stop below entry and the target above entry to preview risk and reward.
        </p>
      )}
    </>
  );
}

function SwingFields({ editor, book }: { editor: Extract<Editor, { kind: "swing" }>; book: InvestingBook }) {
  const { item, thesis } = editor;
  const [strategyId, setStrategyId] = useState(item?.strategyId ?? editor.strategy?.id ?? "");
  const strategy = book.strategies?.find((s) => s.id === strategyId);
  const snapshot = item && (item.strategyId ?? "") === strategyId ? item : undefined;
  const checks = snapshot?.checks ?? strategy?.rules.map((rule) => ({ rule, done: false })) ?? [];
  return (
    <div className="cj-plan">
      <section className="cj-stack">
        <h3 className="cj-kicker">Setup</h3>
        <AssetFields item={item ?? thesis} />
        <label className="cj-field">
          Strategy
          <select name="strategyId" value={strategyId} onChange={(e) => setStrategyId(e.target.value)}>
            <option value="">Independent setup</option>
            {book.strategies?.map((s) => (
              <option value={s.id} key={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <div key={strategyId} className="cj-stack">
          <div className="cj-grid">
            <Field
              name="setup"
              label="Setup name"
              value={snapshot?.setup ?? strategy?.name}
              limit={80}
              placeholder="Weekly support"
            />
            <Field
              name="timeframe"
              label="Timeframe"
              value={snapshot?.timeframe ?? strategy?.timeframe}
              limit={80}
              placeholder="1D"
            />
          </div>
          {!!checks.length && (
            <fieldset className="cj-checks">
              <legend>Entry conditions met</legend>
              {checks.map((check, index) => (
                <label key={index}>
                  <input type="checkbox" name={"check" + index} defaultChecked={check.done} />
                  {check.rule}
                </label>
              ))}
            </fieldset>
          )}
          <Field
            name="exitRule"
            label="Exit rule or invalidation"
            value={snapshot?.exitRule ?? strategy?.exitRule ?? thesis?.invalidation}
          />
        </div>
        <Field
          name="rationale"
          label="Why this entry?"
          kind="area"
          value={item?.rationale ?? thesis?.reasoning}
        />
      </section>
      <section className="cj-stack">
        <h3 className="cj-kicker">Levels &amp; size</h3>
        <Levels item={item} />
        <Field
          name="reviewDate"
          label="Review date (UTC)"
          kind="date"
          value={item?.reviewDate ?? thesis?.reviewDate ?? utcDay()}
        />
        <p className="cj-inline cj-muted">
          <LockKeyhole size={15} /> The first fill locks this plan. Saving a plan never places a trade.
        </p>
      </section>
    </div>
  );
}

export function EditorFields({ editor, book }: { editor: Editor; book: InvestingBook }): ReactNode {
  switch (editor.kind) {
    case "fill":
      return <FillFields editor={editor} book={book} />;
    case "strategy":
      return <StrategyFields item={editor.item} />;
    case "swing":
      return <SwingFields editor={editor} book={book} />;
    case "review": {
      const { review, setup, asset, rationale, exitRule } = editor.swing;
      const position = buildLedger(book.transactions).find((p) => p.swingId === editor.swing.id);
      return (
        <>
          <div className="cj-callout">
            <strong>
              {asset} · {setup}
            </strong>
            <p>{rationale}</p>
            <p>Exit rule · {exitRule}</p>
          </div>
          {position && <Execution swing={editor.swing} position={position} />}
          <Field name="exitReason" label="What made you exit?" kind="area" value={review?.exitReason} />
          <Field name="lesson" label="What would you repeat or change?" kind="area" value={review?.lesson} />
          <label className="cj-field">
            Would you take this trade again?
            <select name="wouldRepeat" defaultValue={review?.wouldRepeat ?? ""} required>
              <option value="">Choose an answer</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
              <option value="unsure">Unsure</option>
            </select>
          </label>
        </>
      );
    }
    case "recurring":
      return (
        <>
          <AssetFields item={editor.item} />
          <div className="cj-grid">
            <Field
              name="budgetUsd"
              label="Planned budget (USD)"
              kind="number"
              value={editor.item?.budgetUsd}
            />
            <Field
              name="everyDays"
              label="Repeat every N days"
              kind="number"
              value={editor.item?.everyDays ?? 7}
            />
          </div>
          <Field
            name="nextDate"
            label="Next reminder (UTC)"
            kind="date"
            value={editor.item?.nextDate ?? utcDay()}
          />
          <p className="cj-muted">
            In-app reminder only. Nothing is purchased or logged until you record a completed buy.
          </p>
        </>
      );
    case "thesis":
      return (
        <>
          <AssetFields item={editor.item} />
          <div className="cj-grid">
            <Field name="horizon" label="Time horizon" value={editor.item?.horizon} placeholder="6 months" />
            <Field
              name="reviewDate"
              label="Review date (UTC)"
              kind="date"
              value={editor.item?.reviewDate ?? utcDay()}
            />
          </div>
          <Field name="reasoning" label="Investment thesis" kind="area" value={editor.item?.reasoning} />
          <Field name="risks" label="Risks" kind="area" value={editor.item?.risks} />
          <Field
            name="invalidation"
            label="What would disprove it?"
            kind="area"
            value={editor.item?.invalidation}
          />
        </>
      );
    case "price": {
      const p = editor.position;
      return (
        <>
          <p>
            Manual USD price for all {p.asset} positions on {p.network}. This replaces any previous estimate
            for this asset and network.
          </p>
          {editor.item && (
            <small>
              Previous observation · {unitPrice(editor.item.priceUsd)} on {editor.item.date}
            </small>
          )}
          <Field
            name="priceUsd"
            label="Observed unit price (USD)"
            kind="number"
            placeholder="Enter the new price"
          />
          <Field
            name="date"
            label="Price date (UTC)"
            kind="date"
            min={p.last}
            max={utcDay()}
            value={utcDay()}
          />
          <p className="cj-muted">
            Enter the date you observed this price. Older prices are hidden after a newer fill.
          </p>
        </>
      );
    }
    case "reschedule":
      return (
        <Field name="reviewDate" label="Next review (UTC)" kind="date" value={editor.swing.reviewDate} />
      );
    case "removeReview":
      return (
        <p>
          Remove your reflection for {editor.swing.asset}? The original swing and all its fills will stay in
          your journal.
        </p>
      );
    case "remove":
      return (
        <p>
          Remove <strong>{editor.label}</strong>? This recalculates associated totals. You cannot undo this
          action.
        </p>
      );
    default:
      return null;
  }
}

export function Execution({ swing, position: p }: { swing: Swing; position: Position }) {
  return (
    <div className="cj-callout cj-execution">
      <div className="cj-row">
        <strong>Plan vs. execution</strong>
        <span>{money(p.fees)} fees</span>
      </div>
      <dl className="cj-stats">
        <div>
          <dt>Avg. entry</dt>
          <dd>
            {unitPrice(p.entryPrice)}
            <small>Plan {unitPrice(swing.entry)}</small>
          </dd>
        </div>
        <div>
          <dt>Avg. exit</dt>
          <dd>
            {p.exitPrice === null ? "—" : unitPrice(p.exitPrice)}
            <small>Target {unitPrice(swing.target)}</small>
          </dd>
        </div>
        <div>
          <dt>Units bought</dt>
          <dd>
            {units(p.bought)}
            <small>Plan {units(swing.quantity)}</small>
          </dd>
        </div>
      </dl>
      <small>
        Unit prices exclude fees.{" "}
        {p.sold > 0 ? "Realized after fees " + signed(p.realizedUsd) : "No exits recorded."}
      </small>
    </div>
  );
}

export function TradeDetail({ swing, showLevels }: { swing: Swing; showLevels: boolean }) {
  return (
    <div className="cj-stack">
      {showLevels && (
        <div className="cj-inline cj-levels">
          <span>
            Stop <b>{unitPrice(swing.stop)}</b>
          </span>
          <ArrowRight size={14} />
          <span>
            Entry <b>{unitPrice(swing.entry)}</b>
          </span>
          <ArrowRight size={14} />
          <span>
            Target <b>{unitPrice(swing.target)}</b>
          </span>
        </div>
      )}
      <p>
        <b>Thesis</b> · {swing.rationale}
      </p>
      <p>
        <b>Exit rule</b> · {swing.exitRule}
      </p>
      {swing.checks.map((check, index) => (
        <span className="cj-inline" key={index}>
          {check.done ? <Check size={15} aria-label="Met" /> : "Not met · "}
          {check.rule}
        </span>
      ))}
    </div>
  );
}
