// What a person or an agent wrote, as Markdown in appOS's document look (.prose, styles.css). Raw HTML in it shows as
// text, and its links open in a new tab.
import type { ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const Link = ({ node: _, ...props }: ComponentProps<"a"> & { node?: unknown }) => <a {...props} target="_blank" rel="noreferrer" />;

export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: Link }}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
