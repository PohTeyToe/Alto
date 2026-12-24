import { useEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { installFromUrl } from "../lib/apps";
import { openApp } from "../lib/files";
import { openAt } from "../lib/opening";
import { addFromLink } from "../lib/add-question";
import { askToInstallFrom, installSource, isPrivateAddress } from "../lib/install-question";
import { say } from "../lib/say";

/**
 * /?install=<url> gets an app and opens it (install links), once the person says so: any page can link here. Only on Home: an app's page puts its own address, query and all, in the shell's (/apps/<id>?…, src/lib/app-url.ts), so an
 * app could ask for an install from anywhere else, and lose its own query to this.
 */
export function InstallLink() {
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const installUrl = pathname === "/" ? params.get("install") : null;
  const handled = useRef(new Set<string>());
  useEffect(() => {
    if (!installUrl) return;
    setParams({}, { replace: true });
    if (handled.current.has(installUrl)) return;
    handled.current.add(installUrl);
    void (async () => {
      const at = installSource(installUrl);
      const app = at && !isPrivateAddress(at) ? await addFromLink(at.href) : "unsigned";
      return app === "unsigned" ? ((await askToInstallFrom(installUrl, "link")) === "yes" ? installFromUrl(installUrl) : undefined) : app;
    })()
      .then((app) => app && openApp(app.id))
      .then(
        (id) => id && openAt({ id }, navigate),
        (e: Error) => say(`Couldn't add the app at ${installUrl.slice(0, 200)}: ${e.message}`, true),
      );
  }, [installUrl, setParams, navigate]);
  return null;
}
