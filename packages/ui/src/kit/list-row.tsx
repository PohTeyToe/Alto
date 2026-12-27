// An app, a service or a thing to add, with what it does and one thing to do with it.
import type { ReactNode } from "react";
import { Icon, type AnyIcon } from "./icons";
import "./list-row.css";

/** `icon`: its brand's mark where it has one. `about`: what it does, in three to five words. `action`: an `IconButton` or a `Menu` on one, to add it or for what else it can do. */
export const ListRow = ({ title, about, icon, media, action }: { title: string; about?: ReactNode; icon?: AnyIcon; media?: ReactNode; action?: ReactNode }) => (
  <div className="list-row">
    <span className="list-media" aria-hidden>
      {icon ? <Icon name={icon} size={20} /> : media}
    </span>
    <span className="list-words">
      <strong>{title}</strong>
      {about && <span>{about}</span>}
    </span>
    {action}
  </div>
);
