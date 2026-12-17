import type { NextConfig } from "next";
import { withAppOS } from "@assistant-ui/appos/next";

const nextConfig: NextConfig = {};

export default withAppOS(nextConfig);
