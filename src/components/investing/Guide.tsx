import { useState } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { RiskBar } from "./Editors";
import type { Page } from "./workspace";

const steps: { page: Page; title: string; copy: string; sample: string; detail: string }[] = [
  {
    page: "Overview",
    title: "Keep two kinds of holdings separate",
    copy: "Use spot for long-term investments. Give each swing its own plan so a short-term exit never consumes your long-term units.",
    sample: "1 ETH held · 0.5 ETH in a swing",
    detail: "Selling 0.5 ETH from the swing leaves the 1 ETH spot holding untouched.",
  },
  {
    page: "Strategies",
    title: "Write rules you can check",
    copy: "Open New strategy. Start from a template or write your own conditions, timeframe and exit rule. Select Use strategy to attach a copy to a swing.",
    sample: "Retest · 4H · Two conditions met",
    detail: "Later changes to the strategy won’t change the original checklist.",
  },
  {
    page: "Swings",
    title: "Define the risk first",
    copy: "Enter your entry, stop and target. Type a quantity or calculate it from your risk amount. Write down your reason. A plan alone changes no balances.",
    sample: "2 units · $100 entry · $95 stop · $115 target",
    detail: "At the planned size, 1R is $10 of risk. The target represents $30, or 3R, before fees.",
  },
  {
    page: "Swings",
    title: "Log what filled",
    copy: "Use Log entry for an actual buy. The first fill locks your plan. Use Add buy or Log exit to scale in or out, entering the actual price and fees each time.",
    sample: "Buy 2 at $100 · $2 fee",
    detail: "The remaining cost is $202, or $101 per unit. The open position has no realized loss.",
  },
  {
    page: "Transactions",
    title: "Check a partial exit",
    copy: "Log a sale of one unit at $110 with a $1 fee from that swing. Inspect or correct fills in Transactions before reviewing. Same-day fills keep their recording order.",
    sample: "How much profit is realized?",
    detail:
      "Proceeds are $109. Subtract the $101 cost for one unit to get $8. The other unit still has a $101 basis.",
  },
  {
    page: "Performance",
    title: "Review after the last sale",
    copy: "Selling the last unit closes the swing. Review why you exited, what you learned and whether you’d repeat it. Start a fresh plan for a re-entry.",
    sample: "Sell the last unit at $115 · $1 fee",
    detail: "The second sale adds $13. Total net is $21, or 2.1R. Performance counts one closed swing.",
  },
  {
    page: "Recurring",
    title: "Track recurring purchases",
    copy: "Set a budget and interval. When the reminder is due, confirm the actual purchase. Each confirmation advances the due date by one interval.",
    sample: "$50 every 7 days",
    detail: "This is an in-app reminder. It never submits orders, sends money or creates fictional buys.",
  },
  {
    page: "Theses",
    title: "Have a reason to revisit",
    copy: "Record your investment case, risks, horizon and what would change your mind. When the review date arrives it appears in the queue. Plan swing copies the idea without changing the thesis.",
    sample: "Review in 30 days",
    detail: "Use Edit thesis to update the reasoning and choose a new date.",
  },
  {
    page: "Overview",
    title: "Keep prices and records current",
    copy: "Add a dated USD price for each asset to estimate unrealized P&L. Update it after a new fill. Use Data & export for backups, and return to the main journal for account controls.",
    sample: "Everything here was an example",
    detail: "No records were saved. You can reopen this tutorial at any time.",
  },
];

export function Guide({ finish }: { finish: (page?: Page) => void }) {
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const step = steps[index];
  const last = index === steps.length - 1;
  return (
    <div className="cj-stack">
      <div className="cj-tour-progress" aria-hidden="true">
        {steps.map((s, i) => (
          <i key={s.title} data-done={i <= index} />
        ))}
      </div>
      <div key={index} aria-live="polite" className="cj-stack cj-step">
        <span className="cj-kicker">
          {step.page} · {index + 1} of {steps.length}
        </span>
        <h3>{step.title}</h3>
        <p>{step.copy}</p>
        <div className="cj-callout">
          <strong>{step.sample}</strong>
          {index === 2 && <RiskBar risk={10} reward={30} />}
          {index === 4 && (
            <div className="cj-actions">
              {["$8", "$9", "$18"].map((option) => (
                <button
                  className="cj-action"
                  key={option}
                  aria-pressed={option === answer}
                  onClick={() => setAnswer(option)}
                >
                  {option}
                </button>
              ))}
            </div>
          )}
          {(index !== 4 || answer) && (
            <p>
              {index === 4 && (answer === "$8" ? "Correct. " : "Account for both fees. ")}
              {step.detail}
            </p>
          )}
        </div>
      </div>
      <div className="cj-row">
        <button className="cj-link" onClick={() => finish(step.page)}>
          Open {step.page}
        </button>
        <div className="cj-actions">
          {index > 0 && (
            <button className="cj-action" onClick={() => setIndex(index - 1)}>
              <ArrowLeft />
              Back
            </button>
          )}
          <button className="cj-primary" onClick={() => (last ? finish("Overview") : setIndex(index + 1))}>
            {last ? (
              <>
                Finish
                <Check />
              </>
            ) : (
              <>
                Continue
                <ArrowRight />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Policy({ privacy, full }: { privacy: boolean; full: () => void }) {
  return (
    <div className="cj-stack cj-policy">
      <p className="cj-muted">Crypto Journal · Private preview · 19 December 2026</p>
      {privacy ? (
        <>
          <h3>Who handles your records</h3>
          <p>
            Philippe.A in Belgium operates this private workspace as part of Memecoin Journal. Contact{" "}
            <a href="mailto:journal.memecoin@gmail.com">journal.memecoin@gmail.com</a> about privacy or your
            account.
          </p>
          <h3>What is saved and why</h3>
          <p>
            Firebase checks your identity and verified email to restrict preview access. We store the assets,
            networks, prices, sizes, fees, dates, reminders, strategies, plans, reviews and notes you save
            under your account in Supabase. We use them to provide your journal, calculations and exports
            under the service agreement.
          </p>
          <p>
            Your device remembers the workspace and theme. Hosting and security providers may process
            connection and request details to operate and protect the service. Some processing may occur
            outside the EEA. Optional Google Analytics depends on your site privacy choice. This workspace
            sends no trade fields to the AI coach and makes no wallet connections.
          </p>
          <h3>Your controls</h3>
          <p>
            Records stay with your account until removed. Use Data &amp; export for a JSON copy, or clear only
            investing records. Deleting your full account also removes these active records. Existing backups
            and limited security records may remain after deletion. Copies you download are your
            responsibility.
          </p>
          <p>
            You may request access, correction, erasure, restriction or portability, object where applicable,
            or contact your data protection authority. See the full notice for providers, analytics choices
            and complaint details.
          </p>
        </>
      ) : (
        <>
          <h3>Using this private preview</h3>
          <p>
            These terms supplement the Memecoin Journal Terms of Use for the invited account. Keep access
            private and use records you have the right to store. Do not enter credentials, seed phrases or
            private keys.
          </p>
          <h3>A manual journal</h3>
          <p>
            This workspace records spot purchases and long-only swings in USD. It has no custody of your
            assets. It does not place, cancel or monitor orders. Stops, targets and recurring purchases are
            plans only. Reminders appear inside the app.
          </p>
          <h3>Check calculations independently</h3>
          <p>
            Realized results use average cost within each position. Estimates rely on prices and fees you
            enter. Examples, strategies and performance summaries are for journaling. They do not provide
            investment or tax advice, guarantees or a tax cost basis. Trading can result in loss.
          </p>
          <h3>Changes and data</h3>
          <p>
            This preview can change or become unavailable. Keep independent exports and verify records against
            your exchange. The main terms cover ownership, service availability, account closure and
            applicable law. Mandatory consumer rights remain unaffected.
          </p>
        </>
      )}
      <button className="cj-action" onClick={full}>
        Read full {privacy ? "Privacy Notice" : "Terms of Use"}
        <ArrowRight />
      </button>
    </div>
  );
}
