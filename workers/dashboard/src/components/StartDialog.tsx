// New app (the header's plus): the dialog a new app starts from, after aiellie.apps' Apps (apps/apps/src/start.tsx).
// From scratch (Create app's name and icon), with the assistant (Developer's chat), or as a copy of an app this device
// has (a fork, lib/fork.ts). The other ways in, a URL, an app file and agents, are a row under them.
import { useEffect, useState } from "react";
import { listApps, type AppSummary } from "../lib/apps";
import { forkRefusal } from "../lib/fork";
import { AppIcon } from "./AppIcon";
import { IconButton } from "./Button";
import { Dialog } from "./Dialog";
import { Icon, type IconName } from "./Icon";

export default function StartDialog({ onClose, onScratch, onAssistant, onCopy, more }: {
  onClose: () => void;
  onScratch: () => void;
  onAssistant: () => void;
  /** Forks the app, after its confirm: whether it was (false: cancelled). What went wrong is shown under the cards. */
  onCopy: (app: AppSummary) => Promise<boolean>;
  more: { icon: IconName; label: string; onClick: () => void }[];
}) {
  const [apps, setApps] = useState<AppSummary[]>();
  const [copying, setCopying] = useState<string>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let stale = false;
    void listApps().then((all) => stale || setApps(all.filter((a) => !forkRefusal(a)).sort((a, b) => a.name.localeCompare(b.name))));
    return () => void (stale = true);
  }, []);
  /** Closes the dialog, then takes the way chosen. */
  const go = (way: () => void) => () => {
    onClose();
    way();
  };

  return (
    <Dialog className="new-app [--start-ground:#e9e7e8] [--start-edge:#ebebeb] [--start-tile:#0000000b] [--start-tile-2:#00000014] [--start-tile-3:#0000001f] [--start-card:#f3f3f3] [--start-card-edge:#0000000c] [--start-close:#7f7d7e] [&.dialog]:w-[min(800px,100vw_-_32px)] h-[min(560px,var(--vv-height,100dvh)_-_32px)] [&.dialog]:max-h-none m-auto [&.dialog]:p-0 overflow-hidden [&.dialog]:bg-(color:--start-ground) [&.dialog]:[box-shadow:inset_0_0_0_1px_var(--start-edge),0_0_0_0.5px_#0000001a,0_4px_4px_#0000000a,0_8px_12px_#00000003] dark:[&.dialog]:[--start-ground:#2b2b2c] dark:[&.dialog]:[--start-edge:#ffffff14] dark:[&.dialog]:[--start-tile:#ffffff12] dark:[&.dialog]:[--start-tile-2:#ffffff1c] dark:[&.dialog]:[--start-tile-3:#ffffff29] dark:[&.dialog]:[--start-card:#353536] dark:[&.dialog]:[--start-card-edge:#ffffff0f] dark:[&.dialog]:[--start-close:#9c9c9c] [&.dialog::backdrop]:bg-[#0000004d] max-xs:top-auto max-xs:right-0 max-xs:bottom-0 max-xs:left-0 [&.new-app.new-app]:max-xs:w-full max-xs:h-[calc(var(--vv-height,100dvh)_-_44px)] max-xs:m-0 max-xs:rounded-[20px_20px_0_0] max-xs:open:[animation:new-app-sheet-in_320ms_cubic-bezier(0.22,1,0.36,1)_backwards]" dismissOnBackdrop onClose={onClose} aria-labelledby="new-app-title">
      <div className="new-app-scroll [&_button]:h-auto [&_button]:p-0 [&_button]:border-0 [&_button]:rounded-none [&_button]:[background:none] [&_button]:text-inherit [&_button]:[font-family:inherit] [&_button]:text-[length:inherit] [&_button]:[font-weight:inherit] [&_button]:[font-style:inherit] [&_button]:leading-[inherit] h-full pt-0 px-4 pb-6 [overflow:hidden_auto] [overscroll-behavior:contain] [scroll-padding:64px_0_24px] [scrollbar-color:var(--start-tile-2)_transparent] [scrollbar-width:thin] [container-type:inline-size] max-xs:pb-[calc(24px_+_env(safe-area-inset-bottom))]">
        <IconButton icon="cancel-01" label="Close" className="new-app-close [.new-app_&]:sticky z-2 top-3.5 float-right [.new-app_&]:w-8 [.new-app_&]:h-8 mt-3.5 -mr-0.5 -mb-10.5 ml-0 [.new-app_&]:rounded-[50%] [.new-app_&]:text-(color:--start-close) [.new-app_&:is(:hover,_:focus-visible)]:bg-(color:--start-tile) [&&.new-app-close]:[.new-app_&:active]:bg-(color:--start-tile-3)" onClick={onClose} />
        <header className="new-app-head flex items-center gap-2 m-0 text-[length:14px] [font-weight:inherit] leading-[20px] h-18 [&.new-app-head]:-ml-1 pb-4 [&.new-app-head]:[&_h2]:m-0 [&_h2]:[font-family:inherit] [&_h2]:text-[length:inherit] [&_h2]:[font-weight:inherit] [&_h2]:[font-style:inherit] [&_h2]:leading-[inherit] [&_svg]:w-4 [&_svg]:h-4">
          <Icon name="add-01" />
          <h2 id="new-app-title">New app</h2>
        </header>
        <div className="new-app-tiles grid grid-cols-[repeat(2,1fr)] gap-4 [&>button]:grid [&>button]:justify-items-center [&>button]:content-center [&>button]:gap-2 [&>button]:h-[102.4px] [&>button]:pt-2 [&>button]:rounded-[10px] [&>button]:bg-(color:--start-tile) [&>button]:text-inherit [&>button]:[transition:background-color_80ms_ease-out] [&_svg]:w-5 [&&.new-app-tiles]:[&_svg]:h-5 [&>button:is(:hover,_:focus-visible)]:bg-(color:--start-tile-2) [&&.new-app-tiles]:[&>button:active]:bg-(color:--start-tile-3) @max-[640px]:gap-2 @max-[430px]:grid-cols-[1fr] @max-[430px]:[&>button]:grid-flow-col @max-[430px]:[&>button]:[justify-content:start] @max-[430px]:[&>button]:gap-3 [&&.new-app-tiles.new-app-tiles]:@max-[430px]:[&>button]:h-13 @max-[430px]:[&>button]:py-0 @max-[430px]:[&>button]:px-4">
          <button type="button" onClick={go(onScratch)}>
            <Icon name="pencil-edit-02" />
            Start from scratch
          </button>
          <button type="button" onClick={go(onAssistant)}>
            <Icon name="sparkles" />
            Make it with the assistant
          </button>
        </div>
        {/* The other ways in, small under the tiles. */}
        <div className="new-app-more [&>button:is(:hover,_:focus-visible)]:bg-(color:--start-tile-2) [&&.new-app-more]:[&>button:active]:bg-(color:--start-tile-3) flex flex-wrap gap-2 mt-3 [&>button]:flex [&>button]:items-center [&>button]:gap-1.5 [&>button]:h-8 [&>button]:py-0 [&>button]:px-3 [&>button]:rounded-[999px] [&>button]:bg-(color:--start-tile) [&>button]:text-inherit [&>button]:text-[length:13px] [&>button]:[transition:background-color_80ms_ease-out] [&_svg]:w-3.5 [&&.new-app-more]:[&_svg]:h-3.5">
          {more.map((m) => (
            <button key={m.label} type="button" onClick={go(m.onClick)}>
              <Icon name={m.icon} />
              {m.label}
            </button>
          ))}
        </div>
        {!!apps?.length && (
          <>
            <h3 className="new-app-lead flex items-center gap-2 m-0 text-[length:14px] [font-weight:inherit] leading-[20px] [&_svg]:w-4 [&_svg]:h-4 sticky z-1 top-0 h-13 mt-4 bg-(color:--start-ground)">
              <Icon name="git-fork" />
              Start with a copy of an app
            </h3>
            {problem && (
              <p className="new-app-problem mt-0 mx-0 mb-2 text-danger" role="alert">
                {problem}
              </p>
            )}
            <ul className="new-app-cards grid grid-cols-[repeat(3,1fr)] gap-[24px_16px] m-0 pt-3 px-0 pb-0 list-none [&_button]:w-full [&_button]:text-inherit [&_button]:leading-[20px] [&_button]:text-center [&_button:disabled:not([aria-busy])]:opacity-50 [&.new-app-cards]:@max-[640px]:grid-cols-[repeat(2,1fr)] @max-[640px]:gap-[20px_12px] [&.new-app-cards]:[.app-info_&]:grid-cols-[repeat(4,1fr)] [.app-info_&]:gap-[20px_12px] [.app-info_&]:pt-3.5 [&.new-app-cards.new-app-cards]:@max-[640px]:[.app-info_&]:grid-cols-[repeat(3,1fr)] [&&.new-app-cards.new-app-cards.new-app-cards]:@max-[430px]:[.app-info_&]:grid-cols-[repeat(2,1fr)] [.app-info_&>li]:relative">
              {apps.map((app) => (
                <li key={app.id}>
                  <button
                    type="button"
                    disabled={!!copying}
                    aria-busy={copying === app.id || undefined}
                    onClick={() => {
                      setCopying(app.id);
                      setProblem(undefined);
                      onCopy(app).then((made) => (made ? onClose() : setCopying(undefined)), (e: unknown) => {
                        setCopying(undefined);
                        setProblem(e instanceof Error ? e.message : String(e));
                      });
                    }}
                  >
                    <span className="new-app-card [--icon:72px] grid place-items-center aspect-[7/5] mb-3 border border-(color:--start-card-edge) rounded-[10px] [background:var(--start-card)_padding-box] [transition:background-color_80ms_ease-out] [.new-app-cards_button:is(:hover,_:active):not(:disabled)>&]:bg-(color:--start-tile-2) [.new-app-cards_button[aria-busy]>&]:bg-(color:--start-tile-2) [&.new-app-card]:[.new-app-cards_button:focus-visible>&]:bg-(color:--start-tile-3) @max-[430px]:[--icon:56px] [.app-info_&]:[--icon:56px] [.app-info_&]:mb-2.5" aria-hidden>
                      <AppIcon name={app.name} icon={app.icon} appKey={app.key} />
                    </span>
                    {app.name}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Dialog>
  );
}
