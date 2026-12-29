// An app's icon on the explore page: the store's icon for it, or, for an app with none, its first
// letter on a plain tile.
import { createContext, useContext } from "react";

/** An app's picture where another set of icons is picked: the shell's page gives it, and by itself each app has its logo. */
export const PictureOf = createContext<(did: string, icon?: string) => string | undefined>((_, icon) => icon);

/** An app's picture alone, as the art has it. */
export function AppImage({ app }: { app: { did: string; icon?: string } }) {
  return <img src={useContext(PictureOf)(app.did, app.icon)} alt="" draggable={false} />;
}

/** `did`: the app's, for its picture in the set of icons that is picked. `size`: its width and height in pixels. It says nothing to a screen reader: the app's name is beside it. */
export function AppIcon({ did, name, icon: given, size = 40 }: { did?: string; name: string; icon?: string; size?: number }) {
  const picture = useContext(PictureOf);
  const icon = did ? picture(did, given) : given;
  return icon ? (
    <img className="ex-appicon" src={icon} alt="" width={size} height={size} draggable={false} />
  ) : (
    <span className="ex-appicon ex-appicon-letter" style={{ width: size, height: size, fontSize: size * 0.45 }} aria-hidden>
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
