import type { CSSProperties, ReactNode } from "react";
import { Icon, type AnyIcon } from "./icons";
import "./logo-list.css";

/** What something is made with, or who it works with: each one's mark on a little of its own `color`, its name, and at the other end what it is there for. With `bare` the marks are drawn larger, on nothing, for apps, whose marks have colors and a shape of their own. With an `href` it is a link. */
export const LogoList = ({ label, items, bare }: { label: string; items: { title: string; icon: AnyIcon; color?: string; about?: ReactNode; href?: string }[]; bare?: boolean }) => (
  <ul className={bare ? "logo-list is-bare" : "logo-list"} aria-label={label}>
    {items.map(({ title, icon, color, about, href }) => {
      const row = (
        <>
          <span className="logo-disc" style={color ? ({ "--color": color } as CSSProperties) : undefined} aria-hidden>
            <Icon name={icon} size={bare ? 24 : 14} />
          </span>
          <span>{title}</span>
          {about && <span>{about}</span>}
        </>
      );
      return <li key={title}>{href ? <a href={href}>{row}</a> : <div>{row}</div>}</li>;
    })}
  </ul>
);
