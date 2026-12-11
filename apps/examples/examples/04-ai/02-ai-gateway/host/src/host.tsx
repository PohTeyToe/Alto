import { aiGateway } from "@assistant-ui/appos";
import { AppOSApp } from "@assistant-ui/appos/react";

// aiGateway sends each of the app's AI calls to this site's backend (api/ai.ts) and streams the answer back.
const ai = aiGateway({ url: "/api/ai" });

export default function Host() {
  return <AppOSApp src="/apps/ai-gateway.wbn" services={{ ai }} permissions={{ ai: "granted" }} style={{ flex: 1 }} />;
}
