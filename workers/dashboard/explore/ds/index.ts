// The appOS design system, as its export gives it: tokens.css, bundle.css, bundle.js and types.d.ts (index.d.ts there).
// One change to bundle.js: `inert` is a boolean, as React 19 reads it (the original passes "" for true).
import "./react-global";
import "./bundle.js";
import "./tokens.css";
import "./bundle.css";

type DS = typeof import("./types");
const ds = (window as unknown as { appOS: DS }).appOS;
export const { NavBar, Footer, Button, Checkbox, Icon } = ds;
export default ds;
