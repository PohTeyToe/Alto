import { pack } from "@assistant-ui/appos/pack";

// `next build` wrote the app as an appOS app in .next/appos/, with appOS's adapter (next.config.ts). This packs it into
// the bundle the host page loads.
const { out, size } = await pack({
  dir: `${import.meta.dirname}/.next/appos`,
  out: `${import.meta.dirname}/../public/apps/nextjs.wbn`,
});
console.log(`packed ${out} (${Math.round(size / 1024)} KB)`);
