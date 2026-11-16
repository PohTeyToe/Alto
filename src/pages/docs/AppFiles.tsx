import { Link } from "react-router";
import { PRODUCT_NAME } from "../../name";

const DEMO = "/examples/todo.wbn";

export function AppFiles() {
  return (
    <>
      <h1>App files</h1>
      <p>What an {PRODUCT_NAME} app file is. Coming soon.</p>

      <h2>Install an app</h2>
      <p>
        Drag a Web Bundle (<code>.wbn</code>) onto {PRODUCT_NAME}. To install
        from a URL, open the home screen with an <code>install</code>{" "}
        parameter:
      </p>
      <pre>
        <code>/?install=&lt;url-of-bundle&gt;</code>
      </pre>
      <p>
        The URL must allow cross-origin requests. Try the demo:{" "}
        <Link to={`/?install=${encodeURIComponent(DEMO)}`}>install Todo</Link>.
      </p>
    </>
  );
}
