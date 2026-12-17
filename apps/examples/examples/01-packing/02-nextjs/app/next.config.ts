import type { NextConfig } from "next";
import { withAppOS } from "@assistant-ui/appos/next";

const nextConfig: NextConfig = {};

// `next build` also writes the app as an appOS app and packs it into dist/app.wbn.
export default withAppOS(nextConfig);
