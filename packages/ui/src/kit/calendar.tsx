// A month of days to pick one from, and the same opened under something on the page. After Base's Calendar, sizes and all,
// drawn with pieces.css. The days, the keyboard and what a screen reader hears are UI SDK's. An entry of its own, so an app
// without one doesn't load it.
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Calendar as CalendarRoot, CalendarDay, CalendarGrid, CalendarHeading, CalendarNext, CalendarPrevious, CalendarWeekday, CalendarWeekdays, CalendarWeeks } from "@ui-sdk/react/calendar";
import { Popover, PopoverContent } from "@ui-sdk/react/popover";
import { useRef } from "react";
import { Icon, Tip } from "./index";

/** `value`: the day picked, as "2026-12-26". It opens on that day's month, or this one. */
export function Calendar({ value, onChange }: { value?: string; onChange: (day: string) => void }) {
  return (
    <CalendarRoot className="calendar" value={value ?? null} deselectable={false} weekdayFormat="two-letter" onValueChange={(day) => typeof day === "string" && onChange(day)}>
      <div className="calendar-head">
        <Tip label="Previous month">
          <CalendarPrevious className="ib">
            <Icon name={ArrowLeft01Icon} />
          </CalendarPrevious>
        </Tip>
        <CalendarHeading />
        <Tip label="Next month">
          <CalendarNext className="ib">
            <Icon name={ArrowRight01Icon} />
          </CalendarNext>
        </Tip>
      </div>
      <CalendarGrid>
        <CalendarWeekdays>{(index) => <CalendarWeekday index={index} />}</CalendarWeekdays>
        <CalendarWeeks>
          {(cell) => (
            <CalendarDay value={cell.date}>
              <span>{Number(cell.date.slice(-2))}</span>
            </CalendarDay>
          )}
        </CalendarWeeks>
      </CalendarGrid>
    </CalendarRoot>
  );
}

/**
 * A calendar under a day that is on the page, `at`: open while it is given. Picking a day, Escape or a press elsewhere
 * closes it (`onClose`), and the focus goes to `refocus`.
 */
export function CalendarPop({ at, onChange, onClose, refocus }: { at?: { anchor: HTMLElement; day: string }; onChange: (day: string) => void; onClose: () => void; refocus: () => HTMLElement | null }) {
  // As it closes it still shows the day it was on.
  const last = useRef(at);
  if (at) last.current = at;
  const content = useRef<HTMLDivElement>(null);
  return (
    <Popover open={!!at} onOpenChange={(open) => !open && onClose()}>
      <PopoverContent ref={content} className="pop calendar-pop" anchor={last.current?.anchor} align="start" sideOffset={6} aria-label="Pick a date" initialFocus={() => content.current?.querySelector<HTMLElement>("td[tabindex='0']") ?? null} finalFocus={refocus}>
        <Calendar value={last.current?.day} onChange={(day) => (onChange(day), onClose())} />
      </PopoverContent>
    </Popover>
  );
}
