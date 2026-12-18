// Code in color, with a button that copies it. Each language's grammar is loaded the first time it is needed, from the app's
// own files (../highlight.ts). An entry of its own, so an app without code doesn't load the highlighter.
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useEffect, useState } from "react";
import { copyText } from "../clipboard";
import { highlightFence } from "../highlight";
import { cx, IconButton } from "./index";

/** A button that copies and says it did. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [said, setSaid] = useState<"Copied" | "Couldn't copy">();
  useEffect(() => {
    if (!said) return;
    const soon = setTimeout(() => setSaid(undefined), 1500);
    return () => clearTimeout(soon);
  }, [said]);
  return <IconButton swap icon={said === "Copied" ? Tick02Icon : Copy01Icon} label={said ?? label} onClick={() => void copyText(text).then(() => setSaid("Copied"), () => setSaid("Couldn't copy"))} />;
}

/** `language` as a fence names it: "tsx", "python", "sh". One without a grammar here, or not known yet, is plain. `bare`: only the code, where its place has a frame and a copy button of its own. */
export function Code({ code, language = "", title, bare }: { code: string; language?: string; title?: string; bare?: boolean }) {
  const [colored, setColored] = useState<{ code: string; language: string; html?: string }>();
  useEffect(() => {
    let current = true;
    // Without its grammar it stays plain.
    highlightFence(code, language).then((html) => current && setColored({ code, language, html }), () => {});
    return () => void (current = false);
  }, [code, language]);
  // While more of it arrives, what is colored stays, with the rest after it in ink.
  const html = colored?.language === language && code.startsWith(colored.code) ? colored.html : undefined;
  const pre = (
    <pre tabIndex={0} aria-label={title ?? "Code"}>
      {html === undefined ? <code>{code}</code> : (
        <code>
          {/* highlight.js's own HTML, with the code escaped. */}
          <span dangerouslySetInnerHTML={{ __html: html }} />
          {code.slice(colored!.code.length)}
        </code>
      )}
    </pre>
  );
  return (
    <div className={cx("code-block", bare && "is-bare")}>
      {!bare && (
        <div className="code-head">
          <span>{title ?? language}</span>
          <CopyButton text={code} label="Copy code" />
        </div>
      )}
      {pre}
    </div>
  );
}
