// Explore, the docs, the privacy policy and the terms as pages of the shell, under its bars and beside its sidebar: the landing
// page's own code draws them (workers/dashboard/explore/Explore.tsx), in the landing page's own styles. Those are its
// files as they are, each kept inside this page's element (explore/scoped-css.ts), so they look here as they do there
// and restyle nothing else of the shell. The design system's dialogs over the page (search, cookies) go in this element
// too (data-ds-root, explore/ds/index.ts).
import "../../explore/in-shell.css";
import "../../explore/ds/tokens.css?scoped";
import "../../explore/ds/bundle.css?scoped";
import "../../explore/explore.css?scoped";
import "../../explore/docs.css?scoped";
import "../../../../apps/examples/gallery/diagram.css?scoped";
import "../../explore/dark.css?scoped";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { keepPlaces, type Places } from "alto-ui/places";
import { useLocation, useNavigate, useNavigationType } from "react-router";
import { copyOf } from "../../app-moves";
import { Explore as LandingPage, GUEST_APPS } from "../../explore/Explore";
import { PlacesHere } from "../../explore/places";
import type { App } from "../../explore/AppDetails";
import { listApps, showOnHome } from "../lib/apps";
import { useAccount } from "../lib/cloud";
import { standInKeys } from "../lib/public-apps";
import { failed } from "../lib/say";
import { signIn } from "../lib/sign-in";
import { useStore } from "../lib/use-store";
import type { Shown } from "../components/ExploreInfo";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { ConfirmDialog } from "../components/HomeSheets";
import { BesidePage, CustomizeBody, CustomizeButton } from "../components/PagePanels";
import { NARROW } from "../components/Panels";
import { useKept } from "../lib/use-kept";
import { STORE_PATH } from "../tabs/tab-ids";
import { shown } from "../lib/timing-watch";
import { onThemeChanged, setTheme, shellScheme } from "../lib/theme";
import { useCloudSignIn } from "../lib/accounts";
import { CLOUD_NAME } from "../lib/live-workers/model";

const loadInfo = () => import("../components/ExploreInfo");
const ExploreInfo = lazy(() => loadInfo().then((m) => ({ default: m.ExploreInfo })));

export function Explore() {
  const { pathname: path } = useLocation();
  useEffect(() => shown(path), [path]);
  const navigate = useNavigate();
  const fromLink = useNavigationType() === "PUSH";
  const member = useAccount().status === "signed-in";
  const { named, signInLabel } = useCloudSignIn();
  const store = useStore();
  const toHome = ({ did }: App) => {
    // Off Home under what stands for it before it is here, or, hidden there since, under its own id.
    void listApps()
      .then((apps) => showOnHome([...standInKeys(did), ...(copyOf(apps, did) ? [copyOf(apps, did)!.id] : [])]))
      .then(() => navigate("/"), failed);
  };
  /** The app whose + someone signed out pressed: it says why it leaves for sign-in, before it does. */
  const [wanted, setWanted] = useState<App>();
  /** The app whose info is beside the page, and the page it was opened on. It stays drawn while it leaves, and a reload finds it open, but for a phone's sheet. */
  const [kept, setKept] = useKept<(Shown & { path: string }) | null>("alto:explore-app", null);
  const [info, setInfo] = useState(() => (matchMedia(NARROW).matches ? null : kept));
  const [open, setOpen] = useState(!!info);
  const show = (to: Shown) => {
    const next = { ...to, path };
    setInfo(next);
    setKept(next);
    setOpen(true);
    setCustomize({ front: false, up: false });
  };
  const close = () => (setOpen(false), setKept(null));
  const opened = open && info?.path === path;
  /** Customize has the same panel, in an app's info's place: `front` while it is what is drawn there, also as it leaves. */
  const [customize, setCustomize] = useState({ front: false, up: false });
  const atStore = path === STORE_PATH;
  const customizing = atStore && customize.up;
  const pressCustomize = () => {
    if (!customizing) close();
    setCustomize({ front: true, up: !customizing });
  };
  const dark = useSyncExternalStore(onThemeChanged, shellScheme) === "dark";
  // Each of them starts at its top, but at a heading its link names, or on the way back where it was left: the shell's page is what scrolls. Drawn for its tab's picture (components/LiveTab.tsx) it is in no page.
  const root = useRef<HTMLDivElement>(null);
  const places = useRef<Places>(null);
  useLayoutEffect(() => {
    const main = root.current?.closest(".main");
    if (!main) return;
    const kept = (places.current = keepPlaces({ key: "alto:explore-places", page: () => location.pathname, scroller: main }));
    return () => {
      places.current = null;
      kept.stop();
    };
  }, []);
  useEffect(() => void (places.current?.goToPlace() || location.hash || root.current?.closest(".main")?.scrollTo(0, 0)), [path]);
  return (
    // The shell's .main scrolls. self-start lets the page grow past the viewport so its background reaches the footer.
    // Mirror the shell's top and bottom padding so the background also covers the header and the phone's safe area.
    <>
      <div
        ref={root}
        className="explore-page flex-1 self-start min-w-0 box-content! min-h-full! overflow-visible! -mt-[var(--header-h)]! pt-[var(--header-h)]! -mb-[var(--safe-bottom)]! pb-[var(--safe-bottom)]!"
        data-ds-root
        data-theme={dark ? "dark" : "light"}
      >
        <PlacesHere value={places}>
          <LandingPage shell={{ path, fromLink, member, dark, setDark: (on) => setTheme(on ? "dark" : "light"), go: (to, replace) => void navigate(to, { replace }), toHome, needsAccount: setWanted, store, detailed: opened ? info.did : undefined, details: (app) => show({ did: app.did, app }) }} />
        </PlacesHere>
      </div>
      <BesidePage
        name="explore-app"
        title={customize.front ? "Customize" : "Info"}
        label={customize.front ? "Customize" : (info?.app?.name ?? "App")}
        open={customizing || opened}
        onClose={() => (customize.front ? setCustomize({ front: true, up: false }) : close())}
        onOpen={() => (customize.front ? setCustomize({ front: true, up: true }) : info && show(info))}
        bar={atStore && <CustomizeButton open={customizing} onPress={pressCustomize} />}
      >
        {customize.front ? <CustomizeBody /> : info && (
          <ErrorBoundary resetOn={info.did} fallback={() => <p className="m-0 py-1 px-4 text-ui leading-ui text-kit-ink-2">Couldn't open this app's info. Reload to try again.</p>}>
            <Suspense>
              <ExploreInfo shown={info} add={(app) => (store ? store.add(app) : GUEST_APPS.has(app.did) ? toHome(app) : setWanted(app))} adding={(app) => store?.adding(app) === true} onShow={show} />
            </Suspense>
          </ErrorBoundary>
        )}
      </BesidePage>
      {wanted && (
        // Out of the page above, whose own styles would restyle it.
        <ConfirmDialog title={`Add ${wanted.name}`} text={named ? `Adding ${wanted.name} takes an ${CLOUD_NAME} account.` : `Adding ${wanted.name} takes an account. Sign in or create one.`} action={signInLabel} harmless onClose={() => setWanted(undefined)} onConfirm={() => signIn("/explore")} />
      )}
    </>
  );
}
