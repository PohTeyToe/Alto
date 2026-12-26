// The panel beside Explore, the app: the one its page has (ExploreInfo.tsx), which Alto draws and answers itself. The app
// only says whose it is (lib/store-shown.ts), so what the panel tells of the person's apps and files stays with Alto, and
// a press on its Add is a press in Alto.
import { Suspense, useState, useSyncExternalStore } from "react";
import apps from "virtual:store-apps";
import { onStoreShown, showInStore, storeShown } from "../lib/store-shown";
import { useStore } from "../pages/Explore";
import { ErrorBoundary } from "./ErrorBoundary";
import { ExploreInfo } from "./ExploreInfo";
import { BesidePage } from "./PagePanels";

export function StoreInfo({ tab }: { tab: string }) {
  const shown = useSyncExternalStore(onStoreShown, storeShown);
  const open = shown?.tab === tab;
  const store = useStore();
  /** It stays drawn while the panel leaves. */
  const [last, setLast] = useState(open ? shown.did : undefined);
  if (open && shown.did !== last) setLast(shown.did);
  const app = apps.find((a) => a.did === last) ?? store?.more.find((a) => a.did === last);
  const show = (did: string) => showInStore({ tab, did });
  return (
    <BesidePage name="explore-app" title="Info" label={app?.name ?? "App"} open={open} onClose={() => showInStore(undefined)} onOpen={() => last && show(last)}>
      {last && (
        <ErrorBoundary resetOn={last} fallback={() => <p className="m-0 py-1 px-4 text-ui leading-ui text-kit-ink-2">Couldn't open this app's info. Reload to try again.</p>}>
          <Suspense>
            <ExploreInfo shown={{ did: last, app }} add={(app) => store?.add(app)} adding={(app) => store?.adding(app) === true} onShow={({ did }) => show(did)} />
          </Suspense>
        </ErrorBoundary>
      )}
    </BesidePage>
  );
}
