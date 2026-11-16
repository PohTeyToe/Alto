import { Link } from "react-router";
import { PRODUCT_NAME } from "../../name";

const DEMO = "/examples/todo.wbn";

export function AppFiles() {
  return (
    <>
      <h1>App files</h1>
      <p>
        An {PRODUCT_NAME} app is a signed Web Bundle (<code>.swbn</code>): a static web app
        packed into one file and signed by its DID. See{" "}
        <Link to="/docs/signing">Signing and identity</Link>.
      </p>

      <h2>Install an app</h2>
      <p>
        Drag a <code>.swbn</code> onto {PRODUCT_NAME}. An unsigned <code>.wbn</code> works too:
        it is signed on this device and becomes an app of your own. To install from a URL,
        open the home screen with an <code>install</code> parameter:
      </p>
      <pre>
        <code>/?install=&lt;url-of-bundle&gt;</code>
      </pre>
      <p>
        The URL must allow cross-origin requests. Installing the same DID again updates the
        app and keeps its data. Try the demo:{" "}
        <Link to={`/?install=${encodeURIComponent(DEMO)}`}>install Todo</Link>.
      </p>
    </>
  );
}
