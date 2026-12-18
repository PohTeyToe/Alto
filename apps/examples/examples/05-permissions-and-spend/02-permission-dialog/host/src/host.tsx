import { AltoApp } from "@alto-os/host/react";
import { echoModel } from "./echo-model";

// "prompt" without onPermissionRequest: <AltoApp> asks the visitor itself, in a small dialog over the frame.
export default function Host() {
  return <AltoApp src="/apps/permission-dialog.wbn" services={{ ai: echoModel }} permissions={{ ai: "prompt" }} style={{ flex: 1 }} />;
}
