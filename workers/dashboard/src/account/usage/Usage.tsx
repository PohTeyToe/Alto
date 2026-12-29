import { UsageRingButton } from "alto-ui/kit/usage-ring";
import { lazy, useRef, useState } from "react";
import { useAccount } from "../../lib/cloud";
import { LazyPart } from "../../components/ErrorBoundary";
import { Tooltip } from "../../components/Tooltip";
import { useUsage } from "./use-usage";

const loadPanel = () => import("./UsagePanel");
const UsagePanel = lazy(() => loadPanel().then((m) => ({ default: m.UsagePanel })));

/**
 * What is left of the person's storage and of today's AI, whichever runs out first: the kit's usage ring
 * (alto-ui/kit/usage-ring) beside their name, in the sidebar's foot (NavSidebar.tsx) and in the pages' corner
 * (HeaderMenus.tsx AccountButton). A press shows the rest over it (UsagePanel.tsx). Only signed in to the Alto Cloud, which counts it.
 */
export function Usage() {
  const signedIn = useAccount().status === "signed-in";
  const usage = useUsage();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (!signedIn) return null;
  const label = !usage ? "Usage" : usage.left === undefined ? "Usage, no limit" : `Usage, ${Math.round(usage.left * 100)}% left`;
  return (
    <>
      <Tooltip
        side="top"
        off={open}
        trigger={
          <UsageRingButton
            ref={button}
            left={usage && (usage.left ?? 1)}
            className="border-0 p-0 outline-none bg-transparent text-kit-ink"
            aria-label={label}
            aria-haspopup="dialog"
            aria-expanded={open}
            data-open={open || undefined}
            onPointerEnter={() => void loadPanel().catch(() => {})}
            onClick={() => setOpen((o) => !o)}
          />
        }
      >
        {label}
      </Tooltip>
      {open && (
        <LazyPart>
          <UsagePanel anchor={button} usage={usage} onClose={() => setOpen(false)} />
        </LazyPart>
      )}
    </>
  );
}
