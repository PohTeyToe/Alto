// The panels open beside a page, as tabs across the top of the one card they share (PagePanels.tsx): the kit's
// strip (packages/ui/src/kit/strip.tsx), each as wide as its name here. After the last is a plus, whose menu has the page's other panels.
import { Strip } from "alto-ui/kit/strip";
import { useRef, useState } from "react";
import { IconButton } from "./Button";
import { Icon, type IconName } from "./Icon";
import { Menu, MenuItem } from "./Menu";
import { TabSelection, lightTab, useTabSlide } from "./Tabs";
import { barFocus, flatBar, tabGlass } from "./looks";

export interface PanelTab<T extends string> {
  id: T;
  label: string;
  icon: IconName;
}

/** `more`: the panels that aren't open. A panel alone is closed by the card's own Close, so its tab has none. */
export function PanelTabs<T extends string>({ tabs, value, more, onChange, onAdd, onClose }: { tabs: PanelTab<T>[]; value: T; more: PanelTab<T>[]; onChange: (id: T) => void; onAdd: (id: T) => void; onClose: (id: T) => void }) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const multiple = tabs.length > 1;
  // The selection inside the tab is positioned against the frame so it reaches under Close too.
  const open = useRef<HTMLDivElement>(null);
  useTabSlide(open, multiple ? value : undefined);
  return (
    <Strip
      named
      label="Panels"
      value={value}
      onChange={(id) => onChange(id as T)}
      tabs={tabs.map((tab) => ({
        id: tab.id,
        fixed: !multiple,
        frame: multiple
          ? { ref: tab.id === value ? open : undefined, className: `${tabGlass} bg-transparent!`, onPointerMove: lightTab }
          : undefined,
        body: (
          <>
            {multiple && <TabSelection />}
            <Icon name={tab.icon} size={14} />
            <span>{tab.label}</span>
          </>
        ),
        end: (
          <button
            type="button"
            aria-label={`Close ${tab.label}`}
            className="flex-none grid place-items-center size-5 mr-1 p-0 border-0 rounded-md bg-transparent text-kit-ink-2 outline-none [&:is(:hover,:focus-visible)]:bg-kit-press [&:is(:hover,:focus-visible)]:text-kit-ink"
            onClick={() => onClose(tab.id)}
          >
            <Icon name="cancel-01" size={12} />
          </button>
        ),
      }))}
      add={
        <>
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
        </>
      }
    />
  );
}
