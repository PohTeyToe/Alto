import "../../app.css";

// An app needs no framework: this one is a page and a script.
const main = document.createElement("main");
main.innerHTML = `
  <h1>No framework</h1>
  <p class="muted">A page and a few lines of TypeScript, embedded by a host that doesn't use React either.</p>
  <p class="card"></p>
`;
document.getElementById("root")!.append(main);

const card = main.querySelector(".card")!;
const show = () => {
  card.textContent = `Running on ${location.host}, in ${document.documentElement.classList.contains("dark") ? "dark" : "light"} mode.`;
};
show();
// The sandbox fires this when the host changes light or dark.
addEventListener("appos:color-scheme", show);
