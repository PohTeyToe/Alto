import { useState } from "react";
import { type ColorSchemePreference } from "@alto-os/host";
import { AppOSApp } from "@alto-os/host/react";

const SCHEMES: ColorSchemePreference[] = ["system", "light", "dark"];

// Pass your site's own theme (e.g. next-themes' resolvedTheme) and the app follows it live, without reloading.
export default function Host() {
  const [scheme, setScheme] = useState<ColorSchemePreference>("system");
  return (
    <>
      <div className="toolbar" role="radiogroup" aria-label="Color scheme">
        {SCHEMES.map((s) => (
          <label key={s}>
            <input type="radio" name="scheme" checked={scheme === s} onChange={() => setScheme(s)} /> {s}
          </label>
        ))}
      </div>
      <AppOSApp src="/apps/color-scheme.wbn" colorScheme={scheme} style={{ flex: 1 }} />
    </>
  );
}
