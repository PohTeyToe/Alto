// The docs reader: a sidebar of pages, grouped by folder, and the current
// page. Routes are hashes (src/route.ts), so every link works offline and
// inside the app's sandbox.
import { build, pages, redirects, version } from "virtual:docs-pages";
import { resolveRoute } from "./route";
import "./styles.css";

const $ = <T extends Element>(sel: string) => document.querySelector(sel) as T;
const nav = $<HTMLElement>(".sidebar");
const list = $<HTMLUListElement>(".pages");
const article = $<HTMLElement>(".page");
const pager = $<HTMLElement>(".pager");
const content = $<HTMLElement>(".content");
const menu = $<HTMLButtonElement>(".menu");
const scrim = $<HTMLElement>(".scrim");

$<HTMLElement>(".version").textContent = `Version ${version}${build === null ? "" : ` (${build})`}`;

// Top-level pages, then a titled list per folder, in content/ order.
const link = (p: (typeof pages)[number]) => `<li><a href="#/${p.slug}" data-slug="${p.slug}">${p.title}</a></li>`;
let html = "";
for (let i = 0; i < pages.length; ) {
  const group = pages[i].group;
  if (group === null) {
    html += link(pages[i++]);
    continue;
  }
  let items = "";
  while (i < pages.length && pages[i].group === group) items += link(pages[i++]);
  html += `<li class="group"><h2 class="group-title">${group}</h2><ul>${items}</ul></li>`;
}
list.innerHTML = html;

function setMenu(open: boolean) {
  nav.classList.toggle("open", open);
  scrim.hidden = !open;
  menu.setAttribute("aria-expanded", String(open));
}
menu.addEventListener("click", () => setMenu(!nav.classList.contains("open")));
scrim.addEventListener("click", () => setMenu(false));
document.addEventListener("keydown", (e) => e.key === "Escape" && setMenu(false));

function route() {
  const { index, section, redirect } = resolveRoute(location.hash, pages, redirects);
  if (redirect) history.replaceState(null, "", redirect);
  const page = pages[index];
  if (article.dataset.slug !== page.slug) {
    article.dataset.slug = page.slug;
    article.innerHTML = page.html;
    document.title = `${page.title} · appOS Docs`;
    const prev = pages[index - 1];
    const next = pages[index + 1];
    pager.innerHTML =
      (prev ? `<a class="prev" href="#/${prev.slug}"><span>Previous</span>${prev.title}</a>` : "<span></span>") +
      (next ? `<a class="next" href="#/${next.slug}"><span>Next</span>${next.title}</a>` : "");
    for (const a of list.querySelectorAll("a")) {
      if (a.dataset.slug === page.slug) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    content.scrollTop = 0;
  }
  const target = section ? document.getElementById(section) : null;
  if (target) target.scrollIntoView({ block: "start" });
  setMenu(false);
}

// Heading links point at their section without leaving the page.
article.addEventListener("click", (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>("a[data-section]");
  if (!a) return;
  e.preventDefault();
  history.replaceState(null, "", `#/${article.dataset.slug}/${a.dataset.section}`);
  route();
});

addEventListener("hashchange", route);
route();
