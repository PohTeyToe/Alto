import { useChange } from "./change";
import { Icon, type AnyIcon } from "./icons";

/** Two icons trading places in one slot: copy and copied, menu and close. */
export function IconSwap({ name, size = 16 }: { name: AnyIcon; size?: number }) {
  const { now, was, n } = useChange(name);
  return (
    <span className="icon-swap" style={{ width: size, height: size }}>
      {was !== undefined && (
        <span key={`was${n}`} className="icon-swap-was">
          <Icon name={was} size={size} />
        </span>
      )}
      <span key={n} className={n > 0 ? "is-new" : undefined}>
        <Icon name={now} size={size} />
      </span>
    </span>
  );
}
