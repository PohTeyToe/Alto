import type { ReactNode } from "react";

/**
 * An empty conversation's start, the Chat page's (pages/DevChat.tsx) and Home's docked chat's (AskAI.tsx `docked`):
 * a face over the greeting, then pills that each send what they stand for, coming in one after another (styles.css
 * .chat-hello, .chat-suggestions). Its own module: AskAI can't import the Chat page, which imports it through DevAsk.
 */
export function ChatHello({ face, greeting, pills }: { face: ReactNode; greeting: ReactNode; pills: { label: string; onPick: () => void }[] }) {
  return (
    <>
      <div className="chat-hello">
        {face}
        <h2>{greeting}</h2>
      </div>
      <div className="chat-suggestions">
        {pills.map((p, i) => (
          <button key={p.label} type="button" className="chat-suggest" style={{ animationDelay: `${120 + i * 70}ms` }} onClick={p.onPick}>
            {p.label}
          </button>
        ))}
      </div>
    </>
  );
}
