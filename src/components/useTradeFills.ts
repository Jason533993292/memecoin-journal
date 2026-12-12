import { useState } from "react";
import type { Trade, TradeFill } from "@/lib/types";
import { fillClosureError, summarizeTradeFills } from "@/lib/tradeInput";

export function useTradeFills(source: Partial<Trade> | null, editing: boolean, quotePerSol: number) {
  const [fills, setFills] = useState<TradeFill[]>(source?.fills || []);
  const [remaining, setRemaining] = useState("");
  const [zeroConfirmed, setZeroConfirmed] = useState(false);
  const [changed, setChanged] = useState(false);
  const receipt = Boolean(source?.walletSource || source?.walletSourceSignatures?.length);
  // A note-only edit must preserve historical amounts, even on older records.
  const recalculate = !receipt && (!editing || changed) && fills.length > 0;
  const summary = recalculate ? summarizeTradeFills(fills, quotePerSol) : null;
  const issue = recalculate ? fillClosureError(fills, remaining, zeroConfirmed) : null;
  const result: Trade["result"] | null = summary ? (summary.pnlQuote > 0 ? "Win" : summary.pnlQuote < 0 ? "Loss" : "BE") : null;

  function update(next: TradeFill[]) {
    setFills(next);
    setChanged(true);
    setZeroConfirmed(false);
    setRemaining("");
  }

  return { fills, setFills, remaining, setRemaining, zeroConfirmed, setZeroConfirmed, receipt,
    update, issue, summary, result };
}
