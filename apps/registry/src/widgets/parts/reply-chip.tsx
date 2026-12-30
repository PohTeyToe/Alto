// A short answer to press, under what was said.
import type { ReactNode } from "react";
import "./reply-chip.css";

export const ReplyChip = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" className="reply-chip" onClick={onClick}>
    {children}
  </button>
);
