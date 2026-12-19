import { useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, X } from "lucide-react";
import { utcDay, type InvestingBook } from "@/lib/investing";
import { lessons, practiceBook } from "./walkthrough";
import { useSpotlight } from "./useSpotlight";
import type { Page } from "./workspace";

export function Guide({
  children,
  close,
  finish,
}: {
  children: (section: Page, example: InvestingBook) => ReactNode;
  close: () => void;
  finish: (section: Page) => void;
}) {
  const [day] = useState(utcDay);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const step = lessons[index];
  const last = index === lessons.length - 1;
  const { dialog, surface, spot, panel } = useSpotlight(step.target);
  const previous = () => setIndex((i) => Math.max(0, i - 1));
  const next = () => (last ? finish("Overview") : setIndex((i) => Math.min(i + 1, lessons.length - 1)));

  return (
    <dialog
      ref={dialog}
      className="cj-guide"
      aria-label="Crypto tutorial"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={(event) => {
        if (event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) return;
        const key = event.key.toLowerCase();
        if (!["k", "l", "arrowleft", "arrowright"].includes(key)) return;
        event.preventDefault();
        if (!event.repeat) {
          if (key === "k" || key === "arrowleft") previous();
          else next();
        }
      }}
    >
      <div className="cj-guide-surface" key={step.page} ref={surface} inert aria-hidden="true">
        <div className="cj-header">
          <div className="cj-width cj-row">
            <strong>Crypto Journal</strong>
            <span className="cj-badge">Practice portfolio</span>
          </div>
        </div>
        <div className="cj-width">{children(step.page, practiceBook(step, day))}</div>
      </div>
      <button
        ref={spot}
        className="cj-highlight"
        tabIndex={-1}
        aria-label={last ? "Finish from highlighted feature" : "Advance from highlighted feature"}
        onClick={next}
      />
      <section ref={panel} className="cj-guide-panel">
        <header>
          <span className="cj-guide-count">
            <span>Practice · </span> {index + 1} of {lessons.length}
          </span>
          <button
            className="cj-link cj-guide-jump"
            title="Leave practice and open this section in your journal"
            aria-label={"Open " + step.page}
            onClick={() => finish(step.page)}
          >
            {step.page} <ArrowUpRight />
          </button>
          <button className="cj-link" aria-label="Close panel" onClick={close}>
            <X />
          </button>
        </header>
        <div className="cj-tour-progress" aria-hidden="true">
          {lessons.map(({ target }, i) => (
            <i key={target} data-done={i <= index} />
          ))}
        </div>
        <div
          className="cj-guide-body"
          aria-live="polite"
          aria-atomic="true"
          tabIndex={0}
          role="region"
          aria-label="Tutorial instructions"
        >
          <div key={step.target} className="cj-step">
            <h2>
              <span className="sr-only">
                {step.page}, step {index + 1} of {lessons.length}.{" "}
              </span>
              {step.title}
            </h2>
            <p>{step.copy}</p>
            {step.target === "sale" ? (
              <>
                <div className="cj-actions">
                  {["$8", "$9", "$18"].map((option) => (
                    <button
                      key={option}
                      className="cj-action"
                      aria-pressed={option === answer}
                      onClick={() => setAnswer(option)}
                    >
                      {option}
                    </button>
                  ))}
                </div>
                <p className="cj-callout">
                  {answer
                    ? (answer === "$8" ? "Correct. " : "Account for both fees. ") + step.tip
                    : "Count only the unit you sold. Pick an amount to check your answer."}
                </p>
              </>
            ) : (
              <p className="cj-callout">{step.tip}</p>
            )}
          </div>
        </div>
        <footer>
          <button className="cj-link" onClick={previous} disabled={!index} aria-keyshortcuts="K ArrowLeft">
            <ArrowLeft /> Back <kbd aria-hidden="true">K</kbd>
          </button>
          <button className="cj-link" onClick={close}>
            Skip tutorial
          </button>
          <button className="cj-primary" onClick={next} aria-keyshortcuts="L ArrowRight">
            {last ? (
              <>
                Finish <Check />
              </>
            ) : (
              <>
                Continue <kbd aria-hidden="true">L</kbd>
                <ArrowRight />
              </>
            )}
          </button>
        </footer>
      </section>
    </dialog>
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
