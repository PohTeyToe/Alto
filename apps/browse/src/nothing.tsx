import { trashUnread, placeName, unlisted } from "./files";
import { useBrowse } from "./browse-context";
import { clearFilter } from "./view-menus";

/** A place with nothing in it: one line on why, over what brings something back and what adds something. */
export function Nothing() {
  const b = useBrowse();
  /** `main`: the first of the two. */
  const button = (label: string, onClick: () => void, main = false) => (
    <button type="button" className={main ? "solid-btn" : "outline-btn"} onClick={onClick}>
      {label}
    </button>
  );
  // The field is empty and ready for other words.
  const clearSearch = () => (b.find(""), document.querySelector<HTMLElement>(".search > input")?.focus());
  const newFile = b.place.at !== "trash" && b.newFile && button("New file", b.newFile);
  const place = b.place;
  const index = b.index!;
  const missing = place.at === "trash" ? (b.trashFailed ? "Couldn't read Trash." : trashUnread(b.trash)) : unlisted(index, place, b.query);
  if (b.total)
    return (
      <>
        <p>Nothing here matches the filter. {missing}</p>
        <div className="alone-do">
          {button("Clear filter", () => clearFilter(b), true)}
          {b.query ? button("Clear search", clearSearch) : newFile}
        </div>
      </>
    );
  // A host out of reach isn't empty.
  if (missing)
    return (
      <>
        <p>
          {b.query && `Nothing found so far for “${b.query}”. `}
          {missing}
        </p>
        <div className="alone-do">
          {button("Try again", b.load, true)}
          {b.query && button("Clear search", clearSearch)}
        </div>
      </>
    );
  if (b.query)
    return (
      <>
        <p>Nothing matches “{b.query.trim()}”. Search looks at names, not at what is in files.</p>
        <div className="alone-do">
          {button("Clear search", clearSearch, true)}
          {newFile}
        </div>
      </>
    );
  if (place.at === "trash") return <p>Trash is empty.</p>;
  return (
    <>
      <p>{place.at === "library" ? "No files yet." : place.folder ? "This folder is empty." : `No files on ${placeName(b.index, place)} yet.`}</p>
      {(b.newFile || b.pickFiles) && (
        <div className="alone-do">
          {b.newFile && button("New file", b.newFile, true)}
          {b.pickFiles && button("Upload files", b.pickFiles, !b.newFile)}
        </div>
      )}
    </>
  );
}
