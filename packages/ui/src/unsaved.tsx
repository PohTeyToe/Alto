import { useEffect, useState } from "react"

import { copyText } from "./clipboard"

/**
 * What a page says over a document whose last changes its file refused: that they are only here, why, and the two ways
 * to keep them. It stays until they are saved, so nobody closes the page thinking they are: closing a tab in Alto asks
 * an app nothing. The page's CSS has alto-ui/unsaved.css.
 *
 * `why`: the file's words, a sentence. `text`: all of it as it is here. `name`: what the download is called.
 * `next`: the next change is another try, for somebody who can make one, while no try is on its way by itself.
 */
export function Unsaved({ why, text, name, next, className }: { why: string; text: () => string; name: string; next?: boolean; className?: string }) {
  const [copied, setCopied] = useState<"Copied" | "Couldn't copy">()
  useEffect(() => {
    if (!copied) return
    const over = setTimeout(() => setCopied(undefined), 3000)
    return () => clearTimeout(over)
  }, [copied])
  return (
    <div role="alert" className={`unsaved ${className ?? ""}`.trim()}>
      <div>
        <strong>Your last changes aren't saved</strong>
        <p>
          {why} Keep a copy before you close this: they are only on this page.
          {next && " Alto tries again after your next change."}
        </p>
      </div>
      <span>
        <button type="button" onClick={() => void copyText(text()).then(() => setCopied("Copied"), () => setCopied("Couldn't copy"))}>
          {copied ?? "Copy text"}
        </button>
        <button type="button" onClick={() => download(text(), name)}>
          Download
        </button>
      </span>
    </div>
  )
}

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }))
  const a = document.createElement("a")
  a.href = url
  a.download = name.replace(/[\\/:*?"<>|\s\p{Cc}]+/gu, " ").trim().slice(-100) || "Text.txt"
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
