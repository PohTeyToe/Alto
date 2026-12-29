import type { CSSProperties, ReactNode } from "react";
import { Icon, type AnyIcon } from "./icons";
import "./logo-list.css";

/** What something is made with, or who it works with: each one's mark on a little of its own `color`, its name, and at the other end what it is there for. An app has its own `picture`, by its address, in place of an icon. With an `href` it is a link. */
export const LogoList = ({ label, items }: { label: string; items: ({ title: string; about?: ReactNode; href?: string } & ({ icon: AnyIcon; color?: string; picture?: undefined } | { picture: string; icon?: undefined; color?: undefined }))[] }) => (
  <ul className="logo-list" aria-label={label}>
    {items.map(({ title, icon, color, picture, about, href }) => {
      const row = (
        <>
          {icon ? (
            <span className="logo-disc" style={color ? ({ "--color": color } as CSSProperties) : undefined} aria-hidden>
              <Icon name={icon} size={14} />
            </span>
          ) : (
            <img className="logo-picture" src={picture} alt="" draggable={false} />
          )}
          <span>{title}</span>
          {about && <span>{about}</span>}
        </>
      );
      return <li key={title}>{href ? <a href={href}>{row}</a> : <div>{row}</div>}</li>;
    })}
  </ul>
);
