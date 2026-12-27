// Share, for a board that is on a link of its own (main.tsx LinkBoard): the link, to copy again. Such links were made
// before sharing took an account; none is made any more. Every other board has Alto's own Share sheet.
import { copyText } from "alto-ui/clipboard";
import { Dialog, TextSwap } from "alto-ui/kit";
import { useEffect, useState } from "react";

export function LinkDialog({ open, onOpenChange, url }: { open: boolean; onOpenChange: (open: boolean) => void; url: string }) {
  const [said, setSaid] = useState<string>();
  useEffect(() => {
    if (!said) return;
    const soon = setTimeout(() => setSaid(undefined), 1500);
    return () => clearTimeout(soon);
  }, [said]);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Share this board"
      about="Anyone who opens this link in Alto can draw on this board with you, live. The link can't be turned off."
      foot={
        <button type="button" className="solid-btn" onClick={() => void copyText(url).then(() => setSaid("Copied"), () => setSaid("Couldn't copy"))}>
          <TextSwap>{said ?? "Copy link"}</TextSwap>
        </button>
      }
    >
      <label className="field">
        <input aria-label="Link" readOnly value={url} onFocus={(e) => e.target.select()} />
      </label>
    </Dialog>
  );
}
