// An app can do only what it was allowed to. Nothing here is asked of the browser: the voice is drawn.
import { AiMagicIcon, Mic01Icon, Notification01Icon } from "@hugeicons/core-free-icons";
import { Icon } from "alto-ui/kit/icons";
import { Switch } from "alto-ui/kit/selection";
import { useState, type CSSProperties } from "react";
import "./widget.css";
import "./app-permissions.css";

const ASKS = [
  { key: "mic", icon: Mic01Icon, name: "Microphone", about: "To hear you" },
  { key: "ai", icon: AiMagicIcon, name: "AI", about: "To write it down" },
  { key: "bell", icon: Notification01Icon, name: "Notifications", about: "To remind you" },
] as const;

export default function AppPermissions() {
  const [on, setOn] = useState({ mic: true, ai: false, bell: false });
  return (
    <section className="widget is-card app-permissions">
      <h2>Apps have to ask</h2>
      <p>Each app runs in a box of its own. Turn things on and off, and see what this one can do.</p>
      <div className="app-permissions-notes" data-mic={on.mic || undefined}>
        <strong>Voice notes</strong>
        <div className="app-permissions-wave" aria-hidden>
          {Array.from({ length: 36 }, (_, i) => (
            <i key={i} style={{ "--i": i, "--tall": 0.25 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)) * 0.75 } as CSSProperties} />
          ))}
        </div>
        <p key={`${on.mic}${on.ai}`}>{!on.mic ? "It can’t hear you." : on.ai ? "“Call Sam about the boat at five.”" : "It hears you, but can’t write it down."}</p>
        {on.bell && (
          <span className="app-permissions-bell">
            <Icon name={Notification01Icon} size={16} />
            Call Sam
          </span>
        )}
      </div>
      <ul className="app-permissions-asks">
        {ASKS.map(({ key, icon, name, about }) => (
          <li key={key}>
            <Icon name={icon} size={20} />
            <span>
              {name}
              <small>{about}</small>
            </span>
            <Switch label={name} on={on[key]} onChange={(to) => setOn({ ...on, [key]: to })} />
          </li>
        ))}
      </ul>
    </section>
  );
}
