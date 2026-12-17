/**
 * The design system's AgentDots, the agent's mark: two dots, a pair of eyes, in an icon's 16px box. At rest they pulse
 * in turn, dimly; under a hovered or focused button they wake up in full ink and blink once (styles.css .agent-dots).
 */
export function AgentDots() {
  return (
    <span className="agent-dots" aria-hidden>
      <span />
      <span />
    </span>
  );
}
