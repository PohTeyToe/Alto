import { useEffect, useState } from "react";
import { applyUpdate, dismissIosHint, shouldShowIosHint, usePwa } from "../lib/pwa";
import { PRODUCT_NAME } from "../name";
import { Icon } from "./Icon";
import { ghostButton } from "./Button";

/** Shows the iOS hint again (the Install Alto menu item, src/components/HeaderMenus.tsx). */
export const SHOW_IOS_HINT = "alto:show-ios-hint";

/** "Update available" when a new version is waiting, and the one-time iOS
 * Add to Home Screen hint. */
export function PwaPrompts() {
  const { updateReady } = usePwa();
  const [iosHint, setIosHint] = useState(false);

  useEffect(() => {
    if (shouldShowIosHint()) {
      setIosHint(true);
      // Once: it doesn't come back on the next visit, closed or not.
      dismissIosHint();
    }
    const show = () => setIosHint(true);
    window.addEventListener(SHOW_IOS_HINT, show);
    return () => window.removeEventListener(SHOW_IOS_HINT, show);
  }, []);

  return (
    <>
      {updateReady && (
        // PWA: the update prompt and the one-time iOS install hint.
        <div className="pwa-banner fixed left-0 right-0 bottom-[calc(16px_+_var(--safe-bottom))] z-26 w-max max-w-[calc(100vw_-_24px)] my-0 mx-auto flex items-center gap-2 py-1 pr-1 pl-3.5 border border-border rounded-full bg-background [box-shadow:0_4px_16px_rgb(0_0_0_/_0.1)] text-ui [&>span]:min-w-0 [&_button.ghost]:flex-none [&_button.ghost]:rounded-full [&_span_svg]:[vertical-align:-2px]" role="region" aria-label="Update">
          <span>Update available</span>
          <button className={ghostButton} onClick={applyUpdate}>
            Reload
          </button>
        </div>
      )}
      {iosHint && !updateReady && (
        <div className="pwa-banner fixed left-0 right-0 bottom-[calc(16px_+_var(--safe-bottom))] z-26 w-max max-w-[calc(100vw_-_24px)] my-0 mx-auto flex items-center gap-2 py-1 pr-1 pl-3.5 border border-border rounded-full bg-background [box-shadow:0_4px_16px_rgb(0_0_0_/_0.1)] text-ui [&>span]:min-w-0 [&_button.ghost]:flex-none [&_button.ghost]:rounded-full [&_span_svg]:[vertical-align:-2px]" role="region" aria-label={`Install ${PRODUCT_NAME}`}>
          <span>
            Install {PRODUCT_NAME}: tap <Icon name="share-03" size={14} /> Share, then Add to Home Screen.
          </span>
          <button className={ghostButton} aria-label="Close" onClick={() => setIosHint(false)}>
            <Icon name="cancel-01" size={14} />
          </button>
        </div>
      )}
    </>
  );
}
