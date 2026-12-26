// The bar: the app, a field to find a component, what the page adds at its end, and for a file Share.
import { Search01Icon } from "@hugeicons/core-free-icons";
import { AppName } from "alto-ui/app-name";
import { SharePill, TextField } from "alto-ui/kit";
import { ThemeToggle } from "alto-ui/kit/theme";
import type { ReactNode } from "react";
import { Mark } from "../../kit/src/mark";

export const Bar = ({ query, onQuery, viewOnly, onShare, children }: { query?: string; onQuery?: (query: string) => void; viewOnly?: boolean; onShare?: () => void; children?: ReactNode }) => (
  <header className="bar">
    <div className="bar-side">
      <span className="pill kit-mark">
        <Mark />
        <span className="sr-only"><AppName /></span>
      </span>
      {onQuery && (
        <div className="registry-find">
          <TextField label="Search components" placeholder="Search" icon={Search01Icon} clear value={query ?? ""} onChange={(e) => onQuery(e.target.value)} />
        </div>
      )}
    </div>
    <div className="bar-side">
      {viewOnly && (
        <p className="pill is-words">
          <span>View only</span>
        </p>
      )}
      {children}
      <div className="pill">
        <ThemeToggle />
      </div>
      {onShare && <SharePill people={[]} onPeople={() => {}} onShare={onShare} />}
    </div>
  </header>
);
