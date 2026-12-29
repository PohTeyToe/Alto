// The board's top bar: the app menu, undo and redo, who is on the board, zoom, AI generation, settings, and share.
import { Add01Icon, AiSparklesIcon, CanvasIcon, MinusSignIcon, Redo02Icon, Settings01Icon, Share08Icon, Undo02Icon } from "@hugeicons/core-free-icons";
import { useAppName } from "alto-ui/app-name";
import { Bar, Icon, IconButton, Item as Row, Line, Menu, NumberPop, Tip } from "alto-ui/kit";
import type { Other } from "./overlay";
import { paint } from "./pickers";

export function TopBar({
  narrow,
  canEdit,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  people,
  here,
  zoom,
  minZoom,
  maxZoom,
  hasItems,
  hasPicked,
  onSelectAll,
  onFitAll,
  onFitPicked,
  onZoom,
  genOpen,
  isMaking,
  onOpenGenerate,
  panel,
  onTogglePanel,
  onOpenSettings,
  onShare,
}: {
  narrow: boolean;
  canEdit: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  people: readonly Other[];
  here?: number;
  zoom: number;
  minZoom: number;
  maxZoom: number;
  hasItems: boolean;
  hasPicked: boolean;
  onSelectAll: () => void;
  onFitAll: () => void;
  onFitPicked: () => void;
  onZoom: (k: number) => void;
  genOpen: boolean;
  isMaking: boolean;
  onOpenGenerate: () => void;
  panel: boolean;
  onTogglePanel: () => void;
  onOpenSettings: () => void;
  onShare: () => void;
}) {
  const name = useAppName();
  const menu = (
    <>
      {canEdit && (
        <>
          <Row icon={AiSparklesIcon} disabled={isMaking} onSelect={onOpenGenerate}>
            Generate board…
          </Row>
          <Line />
        </>
      )}
      <Row shortcut="mod+a" onSelect={onSelectAll} disabled={!hasItems}>
        Select all
      </Row>
      <Row shortcut="shift+1" onSelect={onFitAll}>
        Zoom to fit
      </Row>
      <Row shortcut="shift+0" onSelect={() => onZoom(1)}>
        Zoom to 100%
      </Row>
      <Line />
      <Row icon={Settings01Icon} onSelect={onOpenSettings}>
        Settings
      </Row>
    </>
  );

  return (
    <Bar
      left={
        <>
          {narrow ? (
            <div className="pill">
              <Menu label={name} width={220} trigger={<IconButton icon={CanvasIcon} label={name} />}>
                {menu}
              </Menu>
            </div>
          ) : (
            <Menu
              label={name}
              width={220}
              trigger={
                <button type="button" className="pill is-words">
                  <Icon name={CanvasIcon} />
                  <span>{name}</span>
                </button>
              }
            >
              {menu}
            </Menu>
          )}
          {canEdit && (
            <div className="pill">
              <IconButton icon={Undo02Icon} label="Undo" shortcut="mod+z" disabled={!canUndo} onClick={onUndo} />
              <IconButton icon={Redo02Icon} label="Redo" shortcut="mod+shift+z" disabled={!canRedo} onClick={onRedo} />
            </div>
          )}
        </>
      }
      right={
        <>
          {!canEdit && (
            <p className="pill is-words">
              <span>View only</span>
            </p>
          )}
          {/* The other people on the board right now: a dot each, or a count on an anonymous link board. */}
          {people.length > 0 ? (
            <p className="pill is-words" role="status" aria-label={`${people.length + 1} here`}>
              <span className="cv-peers-dots" aria-hidden>
                {people.slice(0, 4).map((p) => (
                  <span key={p.id} className="cv-peer-dot" style={{ background: paint(p.color) }} />
                ))}
              </span>
              <span>
                <NumberPop value={people.length + 1} /> here
              </span>
            </p>
          ) : (
            !!here &&
            here > 1 && (
              <p className="pill is-words" role="status">
                <span>
                  <NumberPop value={here} /> here
                </span>
              </p>
            )
          )}
          {!narrow && (
            <div className="pill">
              <IconButton icon={MinusSignIcon} label="Zoom out" shortcut="-" disabled={zoom <= minZoom} onClick={() => onZoom(zoom / 1.25)} />
              <Menu label="Zoom" align="center" width={200} tip="Zoom" trigger={<button type="button" className="tb cv-zoom">{Math.round(zoom * 100)}%</button>}>
                <Row shortcut="shift+1" onSelect={onFitAll}>
                  Zoom to fit
                </Row>
                <Row shortcut="shift+2" disabled={!hasPicked} onSelect={onFitPicked}>
                  Zoom to selection
                </Row>
                <Line />
                {[0.5, 1, 2, 4].map((k) => (
                  <Row key={k} checked={Math.abs(zoom - k) < 0.005} shortcut={k === 1 ? "shift+0" : undefined} onSelect={() => onZoom(k)}>
                    {k * 100}%
                  </Row>
                ))}
              </Menu>
              <IconButton icon={Add01Icon} label="Zoom in" shortcut="=" disabled={zoom >= maxZoom} onClick={() => onZoom(zoom * 1.25)} />
            </div>
          )}
          <div className="pill">
            {canEdit && <IconButton icon={AiSparklesIcon} label="Generate board" on={genOpen} disabled={isMaking} onClick={onOpenGenerate} />}
            <IconButton icon={Settings01Icon} label="Settings" on={panel} onClick={onTogglePanel} />
          </div>
          {narrow ? (
            <div className="pill">
              <IconButton icon={Share08Icon} label="Share" onClick={onShare} />
            </div>
          ) : (
            <Tip label="Share">
              <button type="button" className="pill is-words" onClick={onShare}>
                <Icon name={Share08Icon} />
                <span>Share</span>
              </button>
            </Tip>
          )}
        </>
      }
    />
  );
}
