import type { ReactNode } from "react";

/**
 * An empty conversation's start, the Chat page's (pages/DevChat.tsx) and Home's docked chat's (AskAI.tsx `docked`):
 * a face over the greeting, then pills that each send what they stand for, coming in one after another. Its own
 * module: AskAI can't import the Chat page, which imports it through DevAsk.
 */
export function ChatHello({ face, greeting, pills }: { face: ReactNode; greeting: ReactNode; pills: { label: string; onPick: () => void }[] }) {
  return (
    <>
      <div className="chat-hello [.chat-float_&]:mb-2 [.chat-float_&_h2]:text-[length:20px] [.chat-float_&_h2]:leading-[26px] flex flex-col items-center gap-4 mb-5 [&_h2]:m-0 [&_h2]:text-title-lg [&_h2]:leading-[32px] [&_h2]:font-normal [&_h2]:tracking-[-0.01em] [&_h2]:text-center">
        {face}
        <h2>{greeting}</h2>
      </div>
      {/* Requests to try, as agentbase's pills between the greeting and the composer: they rise in one after another,
         lift a pixel under the pointer and give when pressed. */}
      <div className="chat-suggestions flex flex-wrap justify-center gap-2 mb-5">
        {pills.map((p, i) => (
          <button key={p.label} type="button" className="chat-suggest [.chat-float_&]:border-transparent [.chat-float_&]:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] h-auto py-2 px-4 border border-[color-mix(in_srgb,var(--border)_60%,transparent)] rounded-full bg-popover text-ink [font-family:inherit] [font-weight:inherit] [font-style:inherit] text-[length:13px] leading-[20px] [animation:chat-suggest-in_500ms_ease_both] [transition:transform_500ms_cubic-bezier(0.4,0,0.2,1)] hover:[transform:translateY(-1px)] [&.chat-suggest]:active:[transform:scale(0.96)] focus-visible:[outline:2px_solid_var(--ring)] focus-visible:outline-offset-2 motion-reduce:[animation:none]!" style={{ animationDelay: `${120 + i * 70}ms` }} onClick={p.onPick}>
            {p.label}
          </button>
        ))}
      </div>
    </>
  );
}
