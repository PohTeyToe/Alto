import { AppOSApp } from "@assistant-ui/appos/react";

// A Next.js app embeds like any other: its bundle is what `next build` wrote with appOS's adapter.
export default function Host() {
  return <AppOSApp src="/apps/nextjs.wbn" style={{ flex: 1 }} />;
}
