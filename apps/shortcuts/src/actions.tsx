import {
  Add01Icon,
  AiMagicIcon,
  Cancel01Icon,
  CheckListIcon,
  CodeIcon,
  EraserIcon,
  FilterIcon,
  FunctionIcon,
  GitBranchIcon,
  Link01Icon,
  ListSettingIcon,
  Mail01Icon,
  ReplaceIcon,
  Search01Icon,
  SortingAZ01Icon,
  TickDouble01Icon,
} from "@hugeicons/core-free-icons";
import { Icon, IconButton, type AnyIcon } from "alto-ui/kit";
import { usePanels } from "alto-ui/kit/panels";
import { escapes } from "alto-ui/keys";
import { nameMatch } from "alto-ui/find";
import { useRef, useState, type DragEvent } from "react";
import { MAX_STEPS, type Step } from "../shared/model";

type Action<K extends Step["kind"]> = {
  title: string;
  icon: AnyIcon;
  initial: Extract<Step, { kind: K }>;
  hint: string;
};

export const actions = {
  split: { title: "Split text", icon: GitBranchIcon, initial: { kind: "split", by: "commas" }, hint: "Separate a note into items. “1,5” stays one" },
  clean: { title: "Clean up items", icon: EraserIcon, initial: { kind: "clean" }, hint: "Remove bullets, numbers and checkboxes" },
  unique: { title: "Remove duplicates", icon: TickDouble01Icon, initial: { kind: "unique", matchCase: false }, hint: "Keep one copy of each item" },
  count: { title: "Count repeats", icon: FunctionIcon, initial: { kind: "count" }, hint: "Merge repeats into “bread ×2”" },
  sort: { title: "Sort items", icon: SortingAZ01Icon, initial: { kind: "sort", descending: false }, hint: "Order items alphabetically" },
  limit: { title: "Limit items", icon: ListSettingIcon, initial: { kind: "limit", from: "first", count: 10 }, hint: "Keep the first or last few" },
  filter: { title: "Filter items", icon: FilterIcon, initial: { kind: "filter", keep: true, text: "" }, hint: "Keep or remove items with some text" },
  replace: { title: "Replace text", icon: ReplaceIcon, initial: { kind: "replace", find: "", with: "" }, hint: "Change words in every item" },
  template: { title: "Format each item", icon: CodeIcon, initial: { kind: "template", text: "{item}" }, hint: "Add words around each item" },
  tasks: { title: "Get unchecked tasks", icon: CheckListIcon, initial: { kind: "tasks" }, hint: "Keep open Markdown tasks" },
  links: { title: "Clean links", icon: Link01Icon, initial: { kind: "links" }, hint: "Remove trackers from web links" },
  extract: { title: "Extract details", icon: Mail01Icon, initial: { kind: "extract", what: "emails" }, hint: "Pull out emails, #tags, @mentions or numbers" },
  ai: { title: "Ask AI", icon: AiMagicIcon, initial: { kind: "ai", prompt: "" }, hint: "Change items with an instruction" },
} as const satisfies { [K in Step["kind"]]: Action<K> };

export type DragAction = (event: DragEvent, action: Step | number) => void;

export const groups = [
  { title: "Text & lists", kinds: ["split", "clean", "unique", "count", "sort", "limit"] },
  { title: "Filter & change", kinds: ["filter", "replace", "template"] },
  { title: "Extract", kinds: ["tasks", "links", "extract"] },
  { title: "AI", kinds: ["ai"] },
] as const satisfies readonly { title: string; kinds: readonly Step["kind"][] }[];

export function Actions({ add, drag }: { add?: (step: Step) => void; drag: DragAction }) {
  const { closeSheet } = usePanels();
  const [search, setSearch] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const query = search.trim();
  const matches = groups.map(({ title, kinds }) => ({
    title,
    entries: kinds.map((kind) => actions[kind]).filter((a) => nameMatch(a.title + " " + a.hint, query) !== undefined),
  }));
  return (
    <section className="actions" aria-label="Action library">
      <div className="field">
        <Icon name={Search01Icon} />
        <input
          ref={field}
          placeholder="Search actions"
          aria-label="Search actions"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (escapes(e) && search) {
              e.preventDefault();
              e.stopPropagation();
              setSearch("");
            }
          }}
        />
        {search && (
          <IconButton
            icon={Cancel01Icon}
            label="Clear search"
            onClick={() => {
              setSearch("");
              field.current?.focus();
            }}
          />
        )}
      </div>
      {!add && (
        <p className="hint" role="status">
          Remove a step to add another. A shortcut holds {MAX_STEPS}.
        </p>
      )}
      {matches.every((g) => !g.entries.length) && (
        <p className="hint" role="status">
          No actions match. Try “split” or “sort”.
        </p>
      )}
      {matches.map(
        ({ title, entries }) =>
          entries.length > 0 && (
            <div key={title} role="group" aria-label={title}>
              <h3 className="hint">{title}</h3>
              {entries.map(({ title, icon, hint, initial }) => (
                <button
                  key={title}
                  type="button"
                  aria-label={"Add " + title}
                  aria-disabled={!add || undefined}
                  draggable={!!add}
                  onDragStart={(e) => drag(e, initial)}
                  onClick={() => {
                    if (add) {
                      add(initial);
                      closeSheet();
                    }
                  }}
                >
                  <Icon name={icon} />
                  <span>
                    {title}
                    <span className="hint">{hint}</span>
                  </span>
                  <Icon name={Add01Icon} />
                </button>
              ))}
            </div>
          ),
      )}
    </section>
  );
}
