import "./app.css";

// An app needs no framework: this one is a page and a script.
const main = document.createElement("main");
main.innerHTML = `
  <h1>No framework</h1>
  <p class="muted">A page and a few lines of TypeScript, embedded by a host that doesn't use React either.</p>
  <p class="card"></p>
`;
document.getElementById("root")!.append(main);

const card = main.querySelector(".card")!;
const dark = matchMedia("(prefers-color-scheme: dark)");
const show = () => {
  card.textContent = `Running on ${location.host}, in ${dark.matches ? "dark" : "light"} mode.`;
};
show();
// The host's light or dark is this page's prefers-color-scheme, which fires "change" when the host switches.
dark.addEventListener("change", show);
