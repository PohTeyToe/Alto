// For the Inbox app (apps/inbox). `waiting` pairs its Thread with the agent's last Message in it.
import { useState } from "react";
import { Critter, type CritterName } from "alto-ui/kit";
import { Field } from "./field";
import "./widget.css";
import "./inbox-widget.css";

export type Waiting = { thread: string; title: string; by: string; text: string };
const SAMPLE: Waiting[] = [
  { thread: "1", title: "Speed up the build", by: "Claude Code", text: "It's down to 40 seconds! Should I turn on the shared cache too?" },
  { thread: "2", title: "The new calendar", by: "Codex", text: "Two old events have no time zone. Is Lisbon time fine?" },
  { thread: "3", title: "Sunday's photos", by: "Claude Code", text: "I found 14 that are nearly the same. Keep the sharpest one?" },
];
const FACES: CritterName[] = ["duo", "dash", "orb", "arch", "pip"];

/** `onReply`: the thread, and what was written to it. */
export default function InboxWidget({ waiting = SAMPLE, onReply }: { waiting?: Waiting[]; onReply?: (thread: string, text: string) => void }) {
  const [answered, setAnswered] = useState(0);
  const one = waiting[answered];
  const face = FACES[answered % FACES.length]!;
  return (
    <div className="widget is-card inbox-widget">
      {one ? (
        <div key={one.thread}>
          <p className="inbox-widget-said">
            <small>{one.title}</small>
            {one.text}
          </p>
          <span className="inbox-widget-who">
            <Critter name={face} size={80} />
          </span>
          <Field
            label="Reply"
            onSend={(text) => {
              onReply?.(one.thread, text);
              setAnswered(answered + 1);
            }}
          />
        </div>
      ) : (
        <div className="inbox-widget-none">
          <Critter name="pip" size={84} asleep />
          <p>Nobody is waiting for you</p>
        </div>
      )}
    </div>
  );
}
