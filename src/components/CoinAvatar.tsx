"use client";

import { useState } from "react";

export function coinImageUrl(mint?: string) {
  const address = mint?.trim();
  return address && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)
    ? `https://dd.dexscreener.com/ds-data/tokens/solana/${address}.png`
    : undefined;
}

export function CoinAvatar({ mint, symbol, imageUrl }: { mint?: string; symbol?: string; imageUrl?: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const src = [imageUrl?.startsWith("https://") ? imageUrl : undefined, coinImageUrl(mint)]
    .find(url => url && !failed.includes(url));
  if (src) {
    // Metadata images have no fixed dimensions and may come from different exchanges.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full rounded-[inherit] object-cover" onError={() => setFailed(previous => [...previous, src])} />;
  }
  return <span className="flex size-full items-center justify-center rounded-[inherit] bg-indigo-100 font-bold text-indigo-900">{(symbol?.replace(/^\$+/, "") || mint || "?").slice(0, 2).toUpperCase()}</span>;
}
