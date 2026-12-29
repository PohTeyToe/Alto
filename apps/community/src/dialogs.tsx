import { ChoiceField, Switch } from "alto-ui/kit";
import type { useOnce } from "alto-ui/once";
import { useRef, useState } from "react";
import { channelName, LIMITS, SLOW, type Category, type Channel, type Removed } from "../shared/community";
import { FormDialog } from "./form";
import type { Editing, Send } from "./main";
import { saw } from "./saw";

/** What a dialog that changes something takes: `save` says whether it went, and `base` has State's count as the dialog showed it. */
type Saving = { save: (work: Promise<unknown>) => Promise<boolean>; base: { v?: number } };

export function ChannelDialog({ editing, categories, send, once, save, base, onClose, onDone }: Saving & { editing: Extract<Editing, { what: "channel" }>; categories: Category[]; send: Send; once: ReturnType<typeof useOnce>; onClose: () => void; onDone: (id: string) => void }) {
  const c = editing.channel;
  const [name, setName] = useState(c?.name ?? "");
  const [topic, setTopic] = useState(c?.topic ?? "");
  const [adminsOnly, setAdminsOnly] = useState(c?.adminsOnly ?? false);
  const [slow, setSlow] = useState(String(c?.slow ?? 0));
  const [category, setCategory] = useState<string>(editing.category ?? "");
  const [forum, setForum] = useState(c?.forum ?? false);
  const [tags, setTags] = useState(c?.tags.join(", ") ?? "");
  const dialog = useRef(crypto.randomUUID()).current;
  const kept = channelName(name);
  const more = () => ({ topic, adminsOnly, slow: Number(slow), ...(forum ? { tags: tags.split(",") } : {}) });
  const submit = () =>
    save(
      (async () => {
        if (!c) return onDone((await once(dialog, (id) => send.channelNew(id, name, category || null, forum, more(), saw()))).id);
        // Only what was changed here: the rest may have been changed by somebody else since the dialog opened.
        const all = { ...more(), topic: topic.trim(), ...(forum && { tags: [...new Set(tags.split(",").map((t) => t.trim()).filter(Boolean))] }) };
        const changes = Object.fromEntries(Object.entries(all).filter(([part, value]) => String(value) !== String(c[part as keyof Channel])));
        if (kept !== c.name) changes.name = name;
        if (Object.keys(changes).length) await send.channelEdit(c.id, changes, saw(base.v));
        if ((c.category ?? "") !== category) await send.channelMove(c.id, category || null, Number.MAX_SAFE_INTEGER, saw(base.v));
      })(),
    );
  return (
    <FormDialog title={c ? `Edit #${c.name}` : "New channel"} action={c ? "Save" : "Create"} ready={!!kept} onClose={onClose} onSubmit={submit}>
      <label className="panel-named">
        <span>Name</span>
        <span className="field">
          <span className="field-hash" aria-hidden>
            #
          </span>
          <input autoComplete="off" autoFocus placeholder="new-channel" maxLength={LIMITS.name + 8} value={name} onChange={(e) => setName(e.target.value)} />
        </span>
        {name && kept !== name && <small className="quiet">{kept ? `It will be #${kept}.` : "Use letters or digits."}</small>}
      </label>
      <label className="panel-named">
        <span>Topic</span>
        <span className="field">
          <input autoComplete="off" placeholder="What it's for" maxLength={LIMITS.topic} value={topic} onChange={(e) => setTopic(e.target.value)} />
        </span>
      </label>
      {!c && <ChoiceField label="Kind" value={forum ? "forum" : "text"} options={[{ value: "text", label: "Messages" }, { value: "forum", label: "Forum: posts with titles" }]} onChange={(kind) => setForum(kind === "forum")} />}
      {forum && (
        <label className="panel-named">
          <span>Tags</span>
          <span className="field">
            <input autoComplete="off" placeholder="question, bug, idea" value={tags} onChange={(e) => setTags(e.target.value)} />
          </span>
          <small className="quiet">Words to sort its posts by, with commas between them.</small>
        </label>
      )}
      {categories.length > 0 && (
        <ChoiceField label="Category" value={category} options={[{ value: "", label: "No category" }, ...categories.map((x) => ({ value: x.id, label: x.name }))]} onChange={setCategory} />
      )}
      <ChoiceField label="Slow mode" value={slow} options={SLOW.map((s) => ({ value: String(s), label: s === 0 ? "Off" : s < 60 ? `One message every ${s} seconds` : `One message every ${s === 60 ? "minute" : `${s / 60} minutes`}` }))} onChange={setSlow} />
      <label className="panel-switch">
        <span>Only admins post</span>
        <Switch label="Only admins post" on={adminsOnly} onChange={setAdminsOnly} />
      </label>
    </FormDialog>
  );
}

export function CategoryDialog({ category, send, once, save, base, onClose }: Saving & { category?: Category; send: Send; once: ReturnType<typeof useOnce>; onClose: () => void }) {
  const [name, setName] = useState(category?.name ?? "");
  const dialog = useRef(crypto.randomUUID()).current;
  const submit = () => save(category ? send.categoryRename(category.id, name, saw(base.v)) : once(dialog, (id) => send.categoryNew(id, name, saw())));
  return (
    <FormDialog title={category ? `Rename ${category.name}` : "New category"} about={category ? undefined : "Categories group channels in the sidebar."} action={category ? "Save" : "Create"} ready={!!name.trim()} onClose={onClose} onSubmit={submit}>
      <label className="panel-named">
        <span>Name</span>
        <span className="field">
          <input autoComplete="off" autoFocus maxLength={LIMITS.categoryName} value={name} onChange={(e) => setName(e.target.value)} />
        </span>
      </label>
    </FormDialog>
  );
}

/** The community's settings: its name, what it is for and, for the owner, who was removed. */
export function CommunityDialog({ name: seenName, about: seenAbout, removed, onBack, send, save, base, onClose }: Saving & { name: string; about: string; removed: Record<string, Removed>; onBack: (id: string) => void; send: Send; onClose: () => void }) {
  const [was] = useState({ name: seenName, about: seenAbout });
  const [name, setName] = useState(was.name);
  const [about, setAbout] = useState(was.about);
  return (
    <FormDialog title="Community settings" action="Save" ready={!!name.trim()} onClose={onClose} onSubmit={() => {
      const changes = { ...(name.trim() !== was.name && { name }), ...(about.trim() !== was.about && { about }) };
      return Object.keys(changes).length ? save(send.communityEdit(changes, saw(base.v))) : Promise.resolve(true);
    }}>
      <label className="panel-named">
        <span>Name</span>
        <span className="field">
          <input autoComplete="off" autoFocus maxLength={LIMITS.communityName} value={name} onChange={(e) => setName(e.target.value)} />
        </span>
      </label>
      <label className="panel-named">
        <span>About</span>
        <span className="field">
          <textarea rows={3} maxLength={LIMITS.about} placeholder="What this community is for" value={about} onChange={(e) => setAbout(e.target.value)} />
        </span>
      </label>
      {Object.keys(removed).length > 0 && (
        <section className="panel-named" aria-label="Removed">
          <span>Removed</span>
          <ul className="removed">
            {Object.entries(removed).map(([id, r]) => (
              <li key={id}>
                <span>{r.name ?? id}</span>
                <button type="button" className="tb" onClick={() => onBack(id)}>
                  Let back in
                </button>
              </li>
            ))}
          </ul>
          <small className="quiet">Someone let back in needs a new invite.</small>
        </section>
      )}
    </FormDialog>
  );
}
