import { openQuickOpen } from "../lib/sandbox";
import { IconButton } from "./Button";

/** Search, as an icon: at the header's end, before Create. */
export const SearchButton = () => (
  <IconButton label="Search" tip="Search" shortcut="mod+k" icon="search-01" onClick={() => openQuickOpen()} />
);
