import { AppOSApp } from "@assistant-ui/appos/react";

// The bundle is served by this site, so it needs no signature: its URL is its identity.
export default function Host() {
  return <AppOSApp src="/apps/hello.wbn" style={{ flex: 1 }} />;
}
