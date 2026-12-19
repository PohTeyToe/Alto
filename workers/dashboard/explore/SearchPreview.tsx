// The search dialog's second side (Explore.tsx): what the result under the pointer or the arrow keys is, before it is
// opened. An app is its picture, icon, name and what it is for; a guide its opening; a demo its first file.
// It is looked at, not used: the dialog keeps it inert.
import { picture, type App } from "./AppDetails";
import { AppIcon } from "./AppIcon";
import type { Demo } from "./Demos";
import { docIcon, type Doc } from "./Docs";
import { CodeBlock, Icon } from "./ds";
import type { Strings } from "./strings";

export type Found = { app: App } | { doc: Doc } | { demo: Demo };

export function SearchPreview({ found, t }: { found: Found; t: Strings }) {
  if ("app" in found) {
    const { app } = found;
    const shot = picture(app.name);
    return (
      <div className="ex-found">
        {shot ? <img className="ex-details-preview" src={shot} alt="" width={800} height={500} /> : null}
        <div className="ex-found-head">
          <AppIcon name={app.name} {...(app.icon && { icon: app.icon })} size={48} />
          <div className="ex-found-id">
            <h3>{app.name}</h3>
            <span className="ex-found-meta">
              {t.by} {app.publisher}
            </span>
          </div>
        </div>
        <p>{app.description}</p>
      </div>
    );
  }
  const { icon, title, meta } = "doc" in found ? { icon: docIcon(found.doc), title: found.doc.title, meta: `${found.doc.group ? `${found.doc.group} · ` : ""}${found.doc.minutes} ${t.min}` } : { icon: found.demo.icon, title: found.demo.title, meta: found.demo.files[0]?.path };
  return (
    <div className="ex-found">
      <div className="ex-found-head">
        <span className="ex-doc-icon">
          <Icon name={icon} size={20} />
        </span>
        <div className="ex-found-id">
          <h3>{title}</h3>
          <span className="ex-found-meta">{meta}</span>
        </div>
      </div>
      {"doc" in found ? (
        <div className="ex-found-body ex-prose" dangerouslySetInnerHTML={{ __html: found.doc.html }} />
      ) : (
        <>
          <p>{found.demo.summary}</p>
          <div className="ex-found-body">{found.demo.files[0] ? <CodeBlock code={found.demo.files[0].code} copy={false} /> : null}</div>
        </>
      )}
    </div>
  );
}
