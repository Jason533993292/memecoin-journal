export default function CommunityLinks({ className = "" }: { className?: string }) {
  return (
    <nav aria-label="Social links" className={`flex items-center justify-center gap-4 ${className}`}>
      <a
        href="https://www.reddit.com/r/Philcoin_Journal/"
        target="_blank"
        rel="noopener noreferrer"
        className="transition-colors hover:text-[var(--ui-accent,#2383e2)] focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ui-accent,#2383e2)]"
      >
        Reddit
      </a>
      <a
        href="https://x.com/memecoinJourn"
        target="_blank"
        rel="noopener noreferrer"
        className="transition-colors hover:text-[var(--ui-accent,#2383e2)] focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ui-accent,#2383e2)]"
      >
        X
      </a>
    </nav>
  );
}
