import type { ReactNode } from "react";

interface JournalHeadingProps {
  eyebrow: string;
  title: string;
  description?: ReactNode;
  badge?: ReactNode;
  children?: ReactNode;
  tour?: string;
  className?: string;
}

export function JournalHeading({
  eyebrow,
  title,
  description,
  badge,
  children,
  tour,
  className = "",
}: JournalHeadingProps) {
  return (
    <header data-tour={tour} className={`mj-heading ${className}`}>
      <div className="min-w-0">
        <p className="mj-eyebrow">{eyebrow}</p>
        <div className="flex flex-wrap items-center gap-2">
          <h1>{title}</h1>
          {badge}
        </div>
        {description && <p className="mj-description">{description}</p>}
      </div>
      {children}
    </header>
  );
}
