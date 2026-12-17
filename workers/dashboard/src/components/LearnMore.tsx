import type { ReactNode } from "react";
import { Link } from "react-router";

/** The kit's LearnMore (appos-ui/kit): a link onward whose chevron grows a stem into an arrow on hover, a line drawn under its words. */
export function LearnMore({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="learn">
      <span className="learn-text">{children}</span>
      <svg className="learn-arrow" width={16} height={14} viewBox="0 0 16 14" fill="none" aria-hidden>
        <path className="learn-stem" d="M13 7H3.5" pathLength={1} />
        <path className="learn-head" d="M5.5 3 9.5 7l-4 4" />
      </svg>
    </Link>
  );
}
