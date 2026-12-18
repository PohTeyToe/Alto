import type { NextConfig } from "next";
import { withAlto } from "@alto-os/sdk/next";

const nextConfig: NextConfig = {};

// `next build` also writes the app as an Alto app and packs it into dist/app.wbn.
export default withAlto(nextConfig);
