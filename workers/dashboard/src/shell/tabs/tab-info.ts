import { shownExtension } from "alto-ui/file-kinds";
import { publisherLabel } from "../../apps/catalog/publisher";
import { isDevBuild, sourceLabel, type AppSummary, type VerifiedSummary } from "../../apps/records/model";
import { type OpenTiming } from "../../runtime/sandbox/sandbox";
import { runsOn } from "../../runtime/sandbox/origins";
import { type TabInfo } from "./tabs";
import { type LiveFile } from "../../files/livefile/records";
import { isAppItself, liveFileTitle } from "../../files/livefile/names";
import { sandboxOrigin } from "../../runtime/sandbox/origin";

/** What the tab of `shown`, open on `liveFile`, says; `all`: this device's live files. */
export function tabInfoOf(
  shown: AppSummary,
  liveFile: LiveFile | undefined,
  all: LiveFile[],
  extra?: { verified?: VerifiedSummary | null; timing?: OpenTiming | null; error?: string | null },
): TabInfo {
  const origin = sandboxOrigin(runsOn(shown));
  const verified = extra?.verified ?? shown.sandbox?.identity;
  const timing = extra?.timing;
  const name = liveFile ? liveFileTitle(liveFile, shown) : shown.name;
  const file = !!liveFile && !isAppItself(shown, liveFile, all);
  const publisher = publisherLabel({ ...shown, verifiedId: verified?.id }).text;
  return {
    name,
    icon: shown.icon,
    appKey: shown.key,
    file,
    ext: file ? shownExtension({ ext: shown.extension }, name) : undefined,
    error: extra?.error ?? undefined,
    dev: isDevBuild(shown),
    app: { did: shown.bundleId, name: shown.name },
    fileTitle: liveFile?.title,
    title: [
      name,
      publisher,
      `DID: ${shown.bundleId}`,
      `From: ${sourceLabel(shown)}`,
      `Origin: ${origin}`,
      timing && `Opened in ${timing.ms} ms (${timing.path})`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
