/**
 * The design system's AgentDots, the agent's mark: two dots, a pair of eyes, in an icon's 16px box. At rest they pulse
 * in turn, dimly; under a hovered or focused button they wake up in full ink and blink once.
 */
export function AgentDots() {
  return (
    // The agent's mark, as the design system has it: two 6px dots that pulse in turn, the second half a beat behind.
    // Under a hovered or focused button they wake up in full ink and blink once, the second a hair behind. Reduced
    // motion: they hold still.
    <span className="agent-dots flex-none w-4 h-4 inline-flex items-center justify-center gap-1 [&>span]:w-1.5 [&>span]:h-1.5 [&>span]:rounded-[50%] [&>span]:bg-ink-subtle [&>span]:[transition:background-color_150ms_cubic-bezier(0.4,0,0.2,1),opacity_150ms_cubic-bezier(0.4,0,0.2,1)] [&>span]:[animation:agent-blink_1.4s_cubic-bezier(0.4,0,0.2,1)_infinite] [&>span:nth-child(2)]:[animation-delay:0.7s] [button:is(:hover,_:focus-visible)_&>span]:bg-ink [button:is(:hover,_:focus-visible)_&>span]:[animation:agent-wink_0.8s_cubic-bezier(0.4,0,0.2,1)_both] [button:is(:hover,_:focus-visible)_&>span:nth-child(2)]:[animation-delay:60ms] motion-reduce:[&>span]:[transition:none]! motion-reduce:[&>span]:[animation:none]!" aria-hidden>
      <span />
      <span />
    </span>
  );
}
