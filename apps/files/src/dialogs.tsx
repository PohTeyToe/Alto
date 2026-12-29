// Context menu and modal dialogs (rename, new folder, move, confirm) for Files.
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Select,
} from "alto-ui";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { answer, closeMenu, getShown, type Ask, type Snapshot } from "./state";

/** Where a menu hangs from: a point on the page, as the menu's trigger takes it. */
function MenuPoint({ x, y, ref, ...props }: { x: number; y: number; ref?: React.Ref<HTMLSpanElement> } & React.HTMLAttributes<HTMLSpanElement>) {
  return createPortal(<span ref={ref} {...props} aria-hidden className="pointer-events-none fixed size-0" style={{ left: x, top: y }} />, document.body);
}

function askBody(a: Ask): ReactNode {
  switch (a.kind) {
    case "name":
      return <Input name="value" onFocus={(e) => e.currentTarget.select()} defaultValue={a.value} aria-label="Name" maxLength={120} required autoComplete="off" className="h-control-lg" />;
    case "move":
      return (
        <Select name="value" aria-label="Move to" className="h-control-lg w-full">
          {a.targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.path}
            </option>
          ))}
        </Select>
      );
    case "confirm":
      return null;
    default: {
      const unreachable: never = a;
      return unreachable;
    }
  }
}

export function AskDialog({ a }: { a: NonNullable<Snapshot["asking"]> | undefined }) {
  const description = a?.kind === "confirm" ? a.text : undefined;
  const danger = a?.kind === "confirm" && !!a.danger;
  return (
    <Dialog open={!!a} onOpenChange={(open) => !open && answer(null)}>
      {a && (
        <DialogContent
          showCloseButton={false}
          {...(!description && { "aria-describedby": undefined })}
          // Back to what it was asked from (an item, a tool), so the keyboard carries on from there.
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (a.back?.isConnected) a.back.focus();
          }}
        >
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const field = e.currentTarget.elements.namedItem("value") as HTMLInputElement | HTMLSelectElement | null;
              answer(field ? field.value : "");
            }}
          >
            <DialogHeader>
              {/* A long name without spaces wraps, so the buttons stay in the dialog. */}
              <DialogTitle className="[overflow-wrap:anywhere]">{a.title}</DialogTitle>
              {description && <DialogDescription>{description}</DialogDescription>}
            </DialogHeader>
            {askBody(a)}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => answer(null)}>
                Cancel
              </Button>
              <Button type="submit" variant={danger ? "destructive" : "default"}>
                {a.action}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}

/**
 * The menu for an item or the pane. Not modal: a right-click or a "…" elsewhere opens that one's menu at once, where it
 * was asked for (each is its own menu, by `n`), and the menu stands just below the pointer, so letting go of the
 * button picks nothing.
 */
export function Menu({ m }: { m: Snapshot["menu"] }) {
  if (!m) return null;
  return (
    <DropdownMenu key={m.n} modal={false} open={m.open} onOpenChange={(open) => !open && closeMenu()}>
      <DropdownMenuTrigger asChild>
        <MenuPoint x={m.x} y={m.y} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-auto min-w-44"
        // Back to the thing the menu was for, unless an item opened the dialog (which takes focus itself) or another
        // menu took its place (focus there would close it).
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const now = getShown();
          if (!now.asking && now.menu?.n === m.n && m.back?.isConnected) m.back.focus();
        }}
      >
        {m.items.map((i) => (
          <DropdownMenuItem key={i.label} variant={i.danger ? "destructive" : "default"} onSelect={() => i.run()}>
            {i.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
