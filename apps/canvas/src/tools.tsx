// The tools, in one pill at the foot of the board: pick and move, the pens, shapes, lines, words, notes and pictures,
// and at its end the look the tool in hand draws with. A look chosen here is this person's, for now; what a new board
// item starts as for everyone is in the settings.
import { ArrowUpRight01Icon, Cursor02Icon, EraserIcon, HandGrabIcon, HighlighterIcon, Image01Icon, PencilIcon, SolidLine01Icon, StickyNote02Icon, TextIcon } from "@hugeicons/core-free-icons";
import { IconButton, Item as Row, Line, Menu, NumberField, Pop, type AnyIcon } from "alto-ui/kit";
import { COLORS, SHAPES, SIZES, type Settings, type Shape } from "../shared/board";
import type { Tool } from "./board";
import { FILL_ROWS, SHEETS, FontField, Named, RouteField, SHAPE_ICONS, SHAPE_NAMES, Swatches, WidthField, colorName, paint } from "./pickers";

const TOOL_KEY = { select: "v", hand: "h", pen: "p", marker: "m", eraser: "e", line: "l", arrow: "a", text: "t", note: "n" } as const satisfies Record<Exclude<Tool, "shape">, string>;
const SHAPE_KEY: Partial<Record<Shape, string>> = { rect: "r", ellipse: "o" };
export const KEY_TO_TOOL = new Map<string, Tool>(Object.entries(TOOL_KEY).map(([tool, key]) => [key, tool as Tool]));
export const KEY_TO_SHAPE = new Map<string, Shape>(Object.entries(SHAPE_KEY).flatMap(([shape, key]) => (key ? [[key, shape as Shape] as const] : [])));

export function Toolbar({ tool, shape, look, narrow, onTool, onShape, onLook, onPicture }: {
  tool: Tool;
  shape: Shape;
  look: Settings;
  narrow: boolean;
  onTool: (tool: Tool) => void;
  onShape: (shape: Shape) => void;
  onLook: (fields: Partial<Settings>) => void;
  onPicture: () => void;
}) {
  const button = (of: Exclude<Tool, "shape">, icon: AnyIcon, label: string) => <IconButton icon={icon} label={label} shortcut={TOOL_KEY[of]} side="top" on={tool === of} onClick={() => onTool(of)} />;
  /** The color the tool in hand draws with, for the dot that opens its look. */
  const color = tool === "pen" ? look.penColor : tool === "marker" ? look.markerColor : tool === "shape" ? look.fill : tool === "note" ? look.noteFill : tool === "line" || tool === "arrow" ? look.lineColor : "ink";
  const styled = !["select", "hand", "eraser"].includes(tool);
  return (
    <div className="cv-tools">
      <div className="pill" role="toolbar" aria-label="Tools">
        {button("select", Cursor02Icon, "Select")}
        {/* A finger moves the board without it. */}
        {!narrow && button("hand", HandGrabIcon, "Move the board")}
        <span className="pill-line" />
        {button("pen", PencilIcon, "Pen")}
        {button("marker", HighlighterIcon, "Highlighter")}
        {button("eraser", EraserIcon, "Eraser")}
        <span className="pill-line" />
        <Menu label="Shapes" side="top" align="center" width={220} trigger={<IconButton icon={tool === "line" ? SolidLine01Icon : SHAPE_ICONS[shape]} label="Shapes" side="top" on={tool === "shape" || tool === "line"} />}>
          {SHAPES.map((s) => (
            <Row key={s} icon={SHAPE_ICONS[s]} shortcut={SHAPE_KEY[s]} checked={tool === "shape" && shape === s} onSelect={() => onShape(s)}>
              {SHAPE_NAMES[s]}
            </Row>
          ))}
          <Line />
          <Row icon={SolidLine01Icon} shortcut={TOOL_KEY.line} checked={tool === "line"} onSelect={() => onTool("line")}>
            Line
          </Row>
        </Menu>
        {button("arrow", ArrowUpRight01Icon, "Arrow")}
        {button("text", TextIcon, "Text")}
        {button("note", StickyNote02Icon, "Sticky note")}
        <IconButton icon={Image01Icon} label="Picture" side="top" onClick={onPicture} />
        <span className="pill-line" />
        <Pop
          label="Look"
          side="top"
          align="end"
          tip={styled ? "Look" : "Pick a tool that draws to choose its look"}
          disabled={!styled}
          trigger={
            <button type="button" className="ib cv-dot" aria-label={`Look: ${colorName(color)}`}>
              <span data-none={color === "none" || undefined} style={{ background: paint(color) }} />
            </button>
          }
        >
          <div className="cv-pop">
            {(tool === "pen" || tool === "marker") && (
              <>
                <Swatches label="Color" value={tool === "pen" ? look.penColor : look.markerColor} options={COLORS} onChange={(c) => onLook(tool === "pen" ? { penColor: c } : { markerColor: c })} />
                <Named name="Width">
                  <WidthField value={tool === "pen" ? look.penSize : look.markerSize} wide={tool === "marker"} onChange={(n) => onLook(tool === "pen" ? { penSize: n } : { markerSize: n })} />
                </Named>
              </>
            )}
            {tool === "shape" && (
              <>
                <Named name="Fill">
                  <Swatches label="Fill" value={look.fill} options={FILL_ROWS} onChange={(fill) => onLook({ fill })} />
                </Named>
                <Named name="Outline">
                  <Swatches label="Outline" value={look.stroke} options={["none", ...COLORS]} onChange={(stroke) => onLook({ stroke })} />
                </Named>
                <Named name="Width">
                  <WidthField value={look.strokeSize} onChange={(strokeSize) => onLook({ strokeSize })} />
                </Named>
              </>
            )}
            {(tool === "line" || tool === "arrow") && (
              <>
                <Swatches label="Color" value={look.lineColor} options={COLORS} onChange={(lineColor) => onLook({ lineColor })} />
                <div className="panel-two">
                  <Named name="Width">
                    <WidthField value={look.strokeSize} onChange={(strokeSize) => onLook({ strokeSize })} />
                  </Named>
                  <Named name="Path">
                    <RouteField value={look.lineRoute} onChange={(lineRoute) => onLook({ lineRoute })} />
                  </Named>
                </div>
              </>
            )}
            {tool === "note" && <Swatches label="Paper" value={look.noteFill} options={SHEETS} onChange={(noteFill) => onLook({ noteFill })} />}
            {tool === "text" && (
              <div className="panel-two">
                <Named name="Size">
                  <NumberField label="Size" value={look.textSize} min={6} max={400} options={SIZES.map((n) => ({ value: n, label: String(n) }))} onChange={(textSize) => onLook({ textSize })} />
                </Named>
                <Named name="Font">
                  <FontField value={look.font} onChange={(font) => onLook({ font })} />
                </Named>
              </div>
            )}
          </div>
        </Pop>
      </div>
    </div>
  );
}
