// What a person or an agent wrote, as Markdown in Alto's document look (.prose, styles.css). Raw HTML in it shows as
// text, and its links open in a new tab (Written). A remote image would tell its host who read the text and when, so it
// shows as a link to it (as text inside a link); an image from the app's own origin shows.
import { createContext, useContext, useMemo, type ComponentProps, type MouseEvent, type ReactElement } from "react";
import ReactMarkdown, { type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Boundary } from "./boundary";
import { addressed, bounded, tooMuch } from "./markdown-limits";

/** Inside a link's text, where an image can't be a link of its own. */
const InLink = createContext(false);

const stop = (e: MouseEvent) => e.preventDefault();

/**
 * An address somebody wrote, as a link: it opens in a new tab. One with no whole address ("notes.md", "#part") would open
 * this app's own page there, outside Alto, so it opens nothing. What Alto does with the others is the same for any link in
 * an app (workers/sandbox/src/inject.ts).
 */
function Written(props: ComponentProps<"a">) {
  return <a {...props} rel="noreferrer" {...(URL.canParse(props.href ?? "") ? { target: "_blank" } : { onClick: stop, onAuxClick: stop })} />;
}

/** Markdown's link and image, for a renderer of its own (Bakeoff's agent output). */
export const Link = ({ node: _, ...props }: ComponentProps<"a"> & { node?: unknown }) => (
  <InLink.Provider value>
    <Written {...props} />
  </InLink.Provider>
);

/** Another host's: resolved as the browser would (`//host`, `\\host`), not just by its prefix. */
const remote = (src: string) => URL.parse(src, "http://page.invalid/")?.host !== "page.invalid";

export function Image({ node: _, ...props }: ComponentProps<"img"> & { node?: unknown }) {
  const inLink = useContext(InLink);
  const src = typeof props.src === "string" ? props.src : "";
  if (!src || !remote(src)) return <img {...props} />;
  const label = props.alt || "Image";
  return inLink ? label : <Written href={URL.parse(src, "https://page.invalid/")?.href}>{label}</Written>;
}

type Props = { text: string; pre?: (props: ComponentProps<"pre">) => ReactElement; rehype?: Options["rehypePlugins"] };

/** The text as it was written. */
const Plain = ({ text }: { text: string }) => (
  <div className="prose">
    <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{text}</p>
  </div>
);

const Drawn = ({ text, pre, rehype }: Props) => (
  <div className="prose">
    <ReactMarkdown remarkPlugins={[remarkGfm, addressed]} rehypePlugins={[bounded, ...(rehype ?? [])]} components={{ a: Link, img: Image, ...(pre && { pre }) }}>
      {text}
    </ReactMarkdown>
  </div>
);

/**
 * `pre` draws its fenced code, such as in color. `rehype`: steps over its HTML before it is drawn (Community marks mentions).
 * A text that is too much to draw (markdown-limits.ts), or that can't be drawn, shows as it was written, and the page
 * round it goes on.
 */
export function Markdown(props: Props) {
  const { text } = props;
  const much = useMemo(() => tooMuch(text), [text]);
  if (much) return <Plain text={text} />;
  return (
    <Boundary of={text} instead={<Plain text={text} />}>
      <Drawn {...props} />
    </Boundary>
  );
}
