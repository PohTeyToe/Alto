// Who an app is by, with the mark that Alto checked it (apps/catalog/publisher.ts `check`), as an app's own info has it (packages/ui/src/app-info/parts.tsx Verified).
import { publisherLabel, type PublisherOf } from "./publisher";
import { Icon } from "../../components/icon";
import { Tooltip } from "../../components/tooltip";

export const VerifiedMark = ({ who }: { who: string }) => (
  <Tooltip trigger={<span role="img" aria-label="Verified" className="flex-none grid text-kit-blue"><Icon name="checkmark-badge-01" size={16} /></span>}>Verified: signed by {who}</Tooltip>
);

export function AppBy({ app }: { app: PublisherOf }) {
  const { text, who, check } = publisherLabel(app);
  const says = text.replace(/ ✓$/, "");
  return (
    <span className="flex items-center gap-1 min-w-0">
      <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{says.slice(0, 1).toUpperCase() + says.slice(1)}</span>
      {check && <VerifiedMark who={who!} />}
    </span>
  );
}
