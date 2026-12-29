import {
  CheckListIcon,
  Copy01Icon,
  Delete02Icon,
  Edit02Icon,
  FileDownloadIcon,
  FileUploadIcon,
  FlashIcon,
  HelpCircleIcon,
  Link01Icon,
  MoreHorizontalIcon,
  ShoppingBasket01Icon,
} from "@hugeicons/core-free-icons";
import { Icon, IconButton, Item, Line, Menu, Sidebar, SidebarItem, SidebarSection } from "alto-ui/kit";
import { usePanels } from "alto-ui/kit/panels";
import type { Shortcut } from "../shared/model";

const icons = { basket: ShoppingBasket01Icon, tasks: CheckListIcon, links: Link01Icon, bolt: FlashIcon };

export function LibraryNav({
  shortcuts,
  selected,
  select,
  help,
  upload,
}: {
  shortcuts: Shortcut[];
  selected?: string;
  select: (id: string) => void;
  help: () => void;
  upload?: () => void;
}) {
  const { closeSheet } = usePanels();
  return (
    <Sidebar
      label="My shortcuts"
      last={
        <>
          {upload && (
            <SidebarItem icon={FileUploadIcon} onClick={upload}>
              Import shortcut
            </SidebarItem>
          )}
          <SidebarItem icon={HelpCircleIcon} onClick={help}>
            How it works
          </SidebarItem>
        </>
      }
    >
      <SidebarSection label="My shortcuts">
        {shortcuts.map((s) => (
          <SidebarItem
            key={s.id}
            selected={s.id === selected}
            onClick={() => {
              select(s.id);
              closeSheet();
            }}
          >
            {s.name}
          </SidebarItem>
        ))}
      </SidebarSection>
    </Sidebar>
  );
}

export function ShortcutHeader({
  shortcut,
  editable,
  full,
  oversize,
  saveStatus,
  onRename,
  onDuplicate,
  onDownloadNote,
  onExport,
  onDelete,
}: {
  shortcut: Shortcut;
  editable: boolean;
  full: boolean;
  oversize: boolean;
  saveStatus: string;
  onRename: () => void;
  onDuplicate: () => void;
  onDownloadNote: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  return (
    <>
      <Icon name={icons[shortcut.icon]} />
      <span>{shortcut.name}</span>
      <Menu align="end" trigger={<IconButton icon={MoreHorizontalIcon} label="Shortcut options" />}>
        {editable && (
          <Item icon={Edit02Icon} onSelect={onRename}>
            Rename
          </Item>
        )}
        {editable && (
          <Item icon={Copy01Icon} disabled={full || oversize} onSelect={onDuplicate}>
            Duplicate
          </Item>
        )}
        {oversize ? (
          <Item icon={FileDownloadIcon} onSelect={onDownloadNote}>
            Download note
          </Item>
        ) : (
          <Item icon={FileDownloadIcon} onSelect={onExport}>
            Export shortcut
          </Item>
        )}
        {editable && (
          <>
            <Line />
            <Item icon={Delete02Icon} danger onSelect={onDelete}>
              Delete shortcut
            </Item>
          </>
        )}
      </Menu>
      <div className="save" role="status">
        {!editable ? <span className="view-only">View only</span> : <span>{saveStatus}</span>}
      </div>
    </>
  );
}
