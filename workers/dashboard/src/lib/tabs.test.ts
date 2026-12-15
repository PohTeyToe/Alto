// node --test workers/dashboard/src/lib/tabs.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { closeTab, getTabInfo, openTab, setTabInfo } from "./tabs.ts";
import { startId } from "./tab-ids.ts";

test("an app reopened while its pane lingers shows its icon and name in the tab", () => {
  // Its start page's pane reports the header info once, as it mounts (StartPane).
  const id = startId("markdown");
  openTab(id);
  setTabInfo(id, { name: "Markdown", icon: "/icon.svg", appKey: "markdown", title: "Markdown" });
  // Closed, then opened again from Home before AppHost removes the pane: the same pane, which doesn't report again.
  closeTab(id);
  openTab(id);
  assert.deepEqual(
    { name: getTabInfo(id)?.name, icon: getTabInfo(id)?.icon },
    { name: "Markdown", icon: "/icon.svg" },
  );
});
