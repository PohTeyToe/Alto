// Alto's apps as line icons, for the sidebar when Line is picked there (./icon-set): the same gray lines as its files'
// (alto-ui/file-icon). The icons are Hugeicons', and an app whose files have one has the same.
import {
  AiCloudIcon,
  AlarmClockIcon,
  BookOpen01Icon,
  BubbleChatIcon,
  CodeIcon,
  CompassIcon,
  DashboardSquare01Icon,
  FlashIcon,
  Folder01Icon,
  GitBranchIcon,
  GitCommitIcon,
  GitPullRequestIcon,
  InboxIcon,
  KanbanIcon,
  LibraryIcon,
  Mail01Icon,
  NeuralNetworkIcon,
  ShapesIcon,
  SparklesIcon,
  Store01Icon,
  TextIcon,
  TicTacToeIcon,
  ToggleOnIcon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { fileIcon } from "alto-ui/file-icon";
import { firstPartyDids, newApp } from "../../app-moves";

/** By an app's folder: the ones whose files have no icon of their own. */
const APPS = new Map<string, IconSvgElement>([
  ["aigateway", AiCloudIcon],
  ["artifacts", SparklesIcon],
  ["board", KanbanIcon],
  ["browse", LibraryIcon],
  ["chat", BubbleChatIcon],
  ["clock", AlarmClockIcon],
  ["code", CodeIcon],
  ["codestorage", GitBranchIcon],
  ["docs", BookOpen01Icon],
  ["examples", ShapesIcon],
  ["explore", CompassIcon],
  ["files", Folder01Icon],
  ["inbox", InboxIcon],
  ["indexical", DashboardSquare01Icon],
  ["kit", ToggleOnIcon],
  ["mail", Mail01Icon],
  ["markdown", TextIcon],
  ["mint", Store01Icon],
  ["prsummary", GitPullRequestIcon],
  ["riff", NeuralNetworkIcon],
  ["shiplog", GitCommitIcon],
  ["shortcuts", FlashIcon],
  ["tictactoe", TicTacToeIcon],
]);
/** Alto's two under other names than its own. */
const ELSEWHERE = new Map([
  ["did:web:simonfarshid.com:apps:draw", "draw"],
  ["did:web:assistant-ui.com:apps:board", "board"],
]);

/** The line icon of the app `did`: none for an app that isn't Alto's own, which keeps its logo. */
export function lineIcon(did: string): IconSvgElement | undefined {
  const folder = ELSEWHERE.get(did) ?? newApp(firstPartyDids(did)[0]!);
  return folder ? (APPS.get(folder) ?? fileIcon({ did: folder }, undefined)) : undefined;
}
