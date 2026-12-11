import { pack } from "@assistant-ui/appos/pack";

// site/ is the app as it runs: an index.html at its root and the files it loads.
const { out, files, size } = await pack({ dir: "site", out: "dist/app.wbn" });
console.log(`Packed ${files} files into ${out} (${Math.round(size / 1024)} KB)`);
