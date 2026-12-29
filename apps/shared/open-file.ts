// Opens the single LiveWorker file an app runs on: the file Alto opened it on, or one opened by kind.
import { alto, type LiveWorker } from "@alto-os/sdk";
import { errorText } from "alto-ui/error-text";

export async function openAppFile(
  kind: string,
  missing = "Open this app from Alto's Home.",
): Promise<{ worker?: LiveWorker; problem?: string }> {
  let id: string | undefined;
  try {
    id = (await alto.liveFile())?.actor ?? (await alto.files.open({ kind }))?.ids[0];
  } catch (e) {
    return { problem: `Open this app from Alto. (${errorText(e)})` };
  }
  if (!id) return { problem: missing };
  try {
    return { worker: await alto.liveWorkers.open(id) };
  } catch (e) {
    return { problem: errorText(e) };
  }
}
