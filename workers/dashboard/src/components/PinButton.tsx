import { PinIcon } from "@hugeicons/core-free-icons";
import { LikeButton } from "alto-ui/kit/like-button";
import { Tooltip } from "./Tooltip";

/** Pin: the kit's LikeButton with a pin, on a ground of its own, as it stands over a file's picture. */
export const PinButton = ({ pinned, name, onChange, className }: { pinned: boolean; name: string; onChange: (pinned: boolean) => void; className?: string }) => (
  <Tooltip trigger={<LikeButton disc icon={PinIcon} liked={pinned} label={`${pinned ? "Unpin" : "Pin"} ${name}`} className={className} onChange={onChange} />} side="bottom">
    {pinned ? "Unpin" : "Pin"}
  </Tooltip>
);
