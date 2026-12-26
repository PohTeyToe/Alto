// The panels open beside a page, as tabs across the top of the one card they share (PagePanels.tsx): the kit's TabStrip
// (packages/ui/src/kit/tabs.tsx) in the shell, each as wide as its name here. After the last is a plus, whose menu has the page's other panels.
import { Tabs, TabsList, TabsTab } from "@ui-sdk/react/tabs";
import { ScrollFade } from "alto-ui/kit/scroll-fade";
import { useLayoutEffect, useRef, useState } from "react";
import { IconButton } from "./Button";
import { Icon, type IconName } from "./Icon";
import { Menu, MenuItem } from "./Menu";
import { barFocus, flatBar } from "./looks";

export interface PanelTab<T extends string> {
  id: T;
  label: string;
  icon: IconName;
}

/** `more`: the panels that aren't open. A panel alone is closed by the card's own Close, so its tab has none. */
export function PanelTabs<T extends string>({ tabs, value, more, onChange, onAdd, onClose }: { tabs: PanelTab<T>[]; value: T; more: PanelTab<T>[]; onChange: (id: T) => void; onAdd: (id: T) => void; onClose: (id: T) => void }) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  // The open one comes into sight. scrollIntoView would scroll what the strip is in too.
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = strip.current!.querySelector(".scroll-fade")!;
    const tab = scroller.querySelector("[data-open]")?.getBoundingClientRect();
    if (!tab) return;
    const box = scroller.getBoundingClientRect();
    scroller.scrollLeft += Math.min(0, tab.left - box.left) + Math.max(0, tab.right - box.right);
  }, [value, tabs.length]);
  return (
    <div ref={strip} className="flex-1 min-w-0 flex items-center gap-1">
      <ScrollFade x>
        <Tabs value={value} onValueChange={(id: string | null) => id !== null && onChange(id as T)}>
          <TabsList aria-label="Panels" className="flex gap-1">
            {tabs.map((tab) => (
              <div
                key={tab.id}
                role="presentation"
                data-open={tab.id === value || undefined}
                className="flex-none flex items-center h-7 rounded-[10px] text-ui leading-ui text-kit-ink-2 [transition:background-color_120ms_ease-out] hover:text-kit-ink data-open:bg-kit-hover data-open:text-kit-ink"
              >
                <TabsTab
                  value={tab.id}
                  className={`flex items-center gap-1.5 h-7 py-0 pl-2.5 ${tabs.length > 1 ? "pr-1" : "pr-2.5"} border-0 rounded-[10px] bg-transparent text-inherit [font:inherit] font-normal whitespace-nowrap outline-none focus-visible:bg-kit-hover`}
                >
                  <Icon name={tab.icon} size={14} />
                  {tab.label}
                </TabsTab>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close ${tab.label}`}
                    className="flex-none grid place-items-center size-5 mr-1 p-0 border-0 rounded-md bg-transparent text-kit-ink-2 outline-none [&:is(:hover,:focus-visible)]:bg-kit-press [&:is(:hover,:focus-visible)]:text-kit-ink"
                    onClick={() => onClose(tab.id)}
                  >
                    <Icon name="cancel-01" size={12} />
                  </button>
                )}
              </div>
            ))}
          </TabsList>
        </Tabs>
      </ScrollFade>
      {more.length > 0 && (
        <div className={flatBar}>
          <IconButton size="sm" icon="add-01" label="Add a panel" tip="Add" className={barFocus} aria-haspopup="menu" aria-expanded={!!menu} onClick={(e) => setMenu(menu ? null : e.currentTarget)} />
        </div>
      )}
      {menu && (
        <Menu label="Add a panel" anchor={menu} align="start" onClose={() => setMenu(null)}>
          {more.map((tab) => (
            <MenuItem key={tab.id} icon={tab.icon} onClick={() => onAdd(tab.id)}>
              {tab.label}
            </MenuItem>
          ))}
        </Menu>
      )}
    </div>
  );
}
