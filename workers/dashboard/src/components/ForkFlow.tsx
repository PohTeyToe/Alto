// The one way an app is forked (lib/fork.ts), on every screen that offers it: its confirm (forkConfirm) first, then the
// fork, then, when the person owns files of the original, the offer to fork those too (filesForkConfirm). The only
// caller of forkApp, so no screen forks without asking (Alto's pre-push check holds that).
import { useRef, useState } from "react";
import { getApp, type AppSummary, type InstalledApp } from "../lib/apps";
import { ConfirmDialog } from "./HomeSheets";

type Ask = { title: string; text: string; action: string; decline?: string; run: () => Promise<void>; n: number; cancel?: () => void };

/**
 * `start(app)`: asks, then forks; it answers the fork once it is made, or undefined when the person cancels, and rejects
 * when the fork fails. The files offer follows it: `onFilesForked` once they are copied, `onError` when they can't be.
 * Render `dialog`.
 */
export function useForkFlow({ onFilesForked, onError }: { onFilesForked?: (count: number) => void; onError: (e: unknown) => void }) {
  const [ask, setAsk] = useState<Ask>();
  const asks = useRef(0);
  const start = async (app: Pick<InstalledApp, "id" | "name">) => {
    // Loaded on first use: the header's New app has it too, and has no other use for it.
    const { filesForkConfirm, forkApp, forkConfirm, forkFiles, ownedFiles } = await import("../lib/fork");
    return new Promise<AppSummary | undefined>((resolve, reject) => {
      setAsk({
        ...forkConfirm(app),
        n: ++asks.current,
        run: async () => {
          let fork: AppSummary;
          try {
            fork = await forkApp(app.id);
          } catch (e) {
            reject(e);
            return;
          }
          resolve(fork);
          const original = await getApp(app.id);
          const files = original ? await ownedFiles(original) : [];
          if (!files.length) return;
          setAsk({
            ...filesForkConfirm(files.length, fork),
            // The fork is made already: a no is to its files alone.
            decline: "Not now",
            n: ++asks.current,
            run: async () => {
              await forkFiles(app.id, files, fork.id);
              onFilesForked?.(files.length);
            },
          });
        },
        // Closed: cancelled, unless the fork was made or failed already (a later resolve is a no-op).
        cancel: () => resolve(undefined),
      });
    });
  };
  const dialog = ask && (
    <ConfirmDialog
      // Each confirm is its own dialog: a closing one's late close event never closes the next.
      key={ask.n}
      title={ask.title}
      text={ask.text}
      action={ask.action}
      harmless
      decline={ask.decline}
      onClose={() => {
        const mine = ask;
        mine.cancel?.();
        setAsk((a) => (a === mine ? undefined : a));
      }}
      onConfirm={() => {
        const mine = ask;
        const done = () => setAsk((a) => (a === mine ? undefined : a));
        return mine.run().then(done, (e: unknown) => {
          done();
          onError(e);
        });
      }}
    />
  );
  return { start, dialog };
}
