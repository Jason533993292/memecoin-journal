import { useState } from "react";
import { ArrowRight, Pause, Pencil, Play, Trash2 } from "lucide-react";
import { utcDay, type InvestingBook } from "@/lib/investing";
import type { ViewProps } from "./Portfolio";
import { FillRow } from "./Swings";
import { money } from "./workspace";

export function Activity({ book, open }: ViewProps) {
  const [filter, setFilter] = useState("All");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  const items = [...book.transactions]
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter(
      (t) =>
        (filter === "All" || (filter === "Swing fills" ? !!t.swingId : !t.swingId)) &&
        [t.asset, t.network, t.note, t.side, t.date].some((v) =>
          v.toLowerCase().includes(query.trim().toLowerCase()),
        ),
    );
  return (
    <section className="cj-panel">
      <div className="cj-row">
        <div className="cj-toggle">
          {["All", "Spot", "Swing fills"].map((value) => (
            <button
              key={value}
              aria-pressed={filter === value}
              onClick={() => {
                setFilter(value);
                setLimit(20);
              }}
            >
              {value}
            </button>
          ))}
        </div>
        <input
          type="search"
          aria-label="Search transactions"
          placeholder="Asset, note, date or action"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(20);
          }}
        />
      </div>
      {items.length > 0 ? (
        <small>
          {items.length} {items.length === 1 ? "fill" : "fills"} · Newest first · UTC
        </small>
      ) : (
        <div className="cj-empty">
          <h2>{book.transactions.length ? "No matching transactions" : "No trades recorded"}</h2>
          <p>
            Use a spot transaction for long-term holdings. Log swing entries and exits from the matching plan.
          </p>
        </div>
      )}
      {items.slice(0, limit).map((item) => (
        <FillRow
          key={item.id}
          item={item}
          swing={book.swings?.find((s) => s.id === item.swingId)}
          open={open}
        />
      ))}
      {items.length > limit && (
        <button className="cj-action" onClick={() => setLimit((n) => n + 20)}>
          Show more
        </button>
      )}
    </section>
  );
}

export function Recurring({
  book,
  open,
  save,
  busy,
}: ViewProps & { save: (book: InvestingBook, message: string) => Promise<boolean>; busy: boolean }) {
  return (
    <>
      <p className="cj-callout">
        Reminders appear in your review queue. Record only purchases you completed elsewhere. Pausing keeps
        the original due date.
      </p>
      {!book.plans.length && (
        <div className="cj-panel cj-empty">
          <h2>No scheduled purchases</h2>
          <p>Set a budget and interval for a recurring investment.</p>
        </div>
      )}
      {[...book.plans]
        .sort((a, b) => a.nextDate.localeCompare(b.nextDate))
        .map((item) => (
          <article key={item.id} className="cj-panel">
            <div className="cj-row">
              <div>
                <h2 className="cj-inline">
                  {item.asset} · {money(item.budgetUsd)} every{" "}
                  {item.everyDays === 1 ? "day" : item.everyDays + " days"}
                  <span className="cj-badge">
                    {!item.active ? "Paused" : item.nextDate <= utcDay() ? "Due" : "Scheduled"}
                  </span>
                </h2>
                <small>
                  {item.network} · Next reminder {item.nextDate}
                </small>
              </div>
              <div className="cj-actions">
                {item.active && (
                  <button
                    className="cj-action"
                    data-cj-guide="reminder"
                    onClick={() => open({ kind: "fill", plan: item })}
                  >
                    Record completed purchase
                    <ArrowRight />
                  </button>
                )}
                <button
                  className="cj-action"
                  disabled={busy}
                  onClick={() =>
                    void save(
                      {
                        ...book,
                        plans: book.plans.map((p) => (p.id === item.id ? { ...p, active: !p.active } : p)),
                      },
                      item.active ? "Reminder paused" : "Reminder resumed",
                    )
                  }
                >
                  {item.active ? (
                    <>
                      <Pause />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play />
                      Resume
                    </>
                  )}
                </button>
                <button className="cj-action" onClick={() => open({ kind: "recurring", item })}>
                  <Pencil />
                  Edit
                </button>
                <button
                  className="cj-action"
                  aria-label={"Delete " + item.asset + " reminder"}
                  onClick={() =>
                    open({ kind: "remove", list: "plans", id: item.id, label: item.asset + " reminder" })
                  }
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          </article>
        ))}
    </>
  );
}

export function Theses({ book, open }: ViewProps) {
  if (!book.theses.length)
    return (
      <div className="cj-panel cj-empty">
        <h2>What would change your mind?</h2>
        <p>
          Write the case for holding an asset, its risks and when to revisit it. You can turn it into a swing
          plan later.
        </p>
      </div>
    );
  return (
    <div className="cj-cards">
      {[...book.theses]
        .sort((a, b) => a.reviewDate.localeCompare(b.reviewDate))
        .map((item) => (
          <article key={item.id} className="cj-panel">
            <div className="cj-row">
              <h2>
                {item.asset} · {item.network}
              </h2>
              <span className="cj-badge">{item.horizon}</span>
            </div>
            <small>
              {item.reviewDate <= utcDay() ? "Review due" : "Review"} · {item.reviewDate}
            </small>
            <p className="cj-note">{item.reasoning}</p>
            <div className="cj-callout" data-cj-guide="thesis">
              <p>Risks · {item.risks}</p>
              <p>Invalidation · {item.invalidation}</p>
            </div>
            <div className="cj-actions">
              <button className="cj-action" onClick={() => open({ kind: "swing", thesis: item })}>
                Plan swing
                <ArrowRight />
              </button>
              <button className="cj-action" onClick={() => open({ kind: "thesis", item })}>
                <Pencil />
                Edit thesis
              </button>
              <button
                className="cj-action"
                aria-label={"Delete " + item.asset + " thesis"}
                onClick={() =>
                  open({ kind: "remove", list: "theses", id: item.id, label: item.asset + " thesis" })
                }
              >
                <Trash2 />
              </button>
            </div>
          </article>
        ))}
    </div>
  );
}
