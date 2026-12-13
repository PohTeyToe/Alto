// A copy of assistant-ui/tracehub tracehub/src/web/styles.ts at 730b10940fcf429da6a6eca06c324b1a1a9d24f2: change it there, then pnpm tracehub:sync.
// The assistant-ui design law at reading density, in plain CSS: every
// neutral on one low chroma tint, no hue in the chrome, no shadows, and
// hairlines only between objects of different kinds.

import {
  ANTIGRAVITY_MARK,
  CLAUDE_MARK,
  CODEX_MARK,
  OPENCODE_MARK,
} from "./marks.js";

const svg = (body: string) =>
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`,
  );
// Lucide's "chevron-down" and "git-commit-horizontal".
const CHEVRON = svg(`<path d="m6 9 6 6 6-6"/>`);
const COMMIT = svg(
  `<circle cx="12" cy="12" r="3"/><line x1="3" x2="9" y1="12" y2="12"/><line x1="15" x2="21" y1="12" y2="12"/>`,
);
// Lucide's "bot".
const SYSTEM = svg(
  `<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>`,
);
const uri = (mark: string) => "data:image/svg+xml," + encodeURIComponent(mark);

export const SANS_FONT = "/fonts/public-sans.woff2";
const MONO_FONT = "/fonts/jetbrains-mono.woff2";

export const CSS = `
@font-face{font-family:"Public Sans";font-style:normal;font-weight:100 900;font-display:swap;src:url("${SANS_FONT}") format("woff2")}
@font-face{font-family:"JetBrains Mono";font-style:normal;font-weight:100 800;font-display:swap;src:url("${MONO_FONT}") format("woff2")}
:root{color-scheme:light dark;--tint:106;--bg:oklch(0.992 0.002 var(--tint));--fg:oklch(0.145 0.006 var(--tint));--strong:oklch(0.1 0.006 var(--tint));--muted:oklch(0.52 0.007 var(--tint));--field:oklch(0.145 0.006 var(--tint)/4.5%);--hover:oklch(0.145 0.006 var(--tint)/6%);--line:oklch(0.145 0.006 var(--tint)/10%);--ring:oklch(0.145 0.006 var(--tint)/55%);--bubble:color-mix(in oklab,var(--fg) 4.5%,var(--bg));--sans:"Public Sans",ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;--mono:"JetBrains Mono",ui-monospace,"SF Mono",Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root{--bg:oklch(0.17 0.003 var(--tint));--fg:oklch(0.955 0.002 var(--tint));--strong:oklch(1 0 0);--muted:oklch(0.7 0.006 var(--tint));--field:oklch(0.985 0.002 var(--tint)/5%);--hover:oklch(0.985 0.002 var(--tint)/8%);--line:oklch(0.985 0.002 var(--tint)/10%);--ring:oklch(0.985 0.002 var(--tint)/60%);--bubble:color-mix(in oklab,var(--fg) 5%,var(--bg))}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:13px/20px var(--sans);font-synthesis-weight:none;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility}
::selection{background:color-mix(in oklab,var(--fg) 15%,transparent)}
:focus-visible{outline:2px solid var(--ring);outline-offset:2px;border-radius:4px}
a{color:inherit;text-decoration:none}a:hover{text-decoration:underline;text-underline-offset:3px}
code,pre{font-family:var(--mono);font-variant-ligatures:none}code{font-size:12px}
time{white-space:nowrap}
.bar{display:flex;align-items:center;gap:8px;height:48px;padding:0 16px;border-bottom:1px solid var(--line)}
.bar .home{font-weight:600;color:var(--strong)}
.bar .sep{color:var(--muted);opacity:.4}
.bar .crumb{color:var(--muted);white-space:nowrap}.bar a.crumb:hover{color:var(--fg)}
.bar .crumb.here{color:var(--fg);font-family:var(--mono);font-size:12px;overflow:hidden;text-overflow:ellipsis}
.bar .end{margin-left:auto;display:flex;gap:16px;font-size:12px;color:var(--muted);white-space:nowrap}.bar .end a:hover{color:var(--fg)}
main{max-width:44rem;margin:0 auto;padding:20px 16px 64px}
main:has(>.wrap){max-width:none;padding:0}
h1{font-size:18px;line-height:26px;letter-spacing:-.015em;font-weight:600;color:var(--strong);margin:0;text-wrap:balance}
h1 .num{color:var(--muted);font-weight:400}
h2{font-size:18px;line-height:26px;letter-spacing:-.015em;font-weight:600;color:var(--strong);margin:0;text-wrap:balance}
main>p{margin:8px 0 0;max-width:36rem}main>h1+p{font-size:14px;line-height:22px}.action{text-decoration:underline;text-decoration-color:color-mix(in oklab,currentColor 40%,transparent);text-underline-offset:3px}.action:hover{text-decoration-color:currentColor}
.meta,.muted{color:var(--muted);margin:0}.meta{font-size:12px;line-height:20px}main>.muted{margin-top:8px}
.user{display:inline-flex;align-items:center;gap:6px;font-weight:500;color:var(--fg)}.meta .user{vertical-align:middle}
.face{width:16px;height:16px;border-radius:50%;background:var(--field)}
.wrap{display:grid;grid-template-columns:300px minmax(0,1fr);max-width:1480px;margin:0 auto;min-height:calc(100vh - 49px)}
.rail{position:sticky;top:0;align-self:start;max-height:100vh;overflow:auto;padding:20px 12px 24px 8px}
.wrap::before{content:"";grid-area:1/1;border-right:1px solid var(--line)}.rail{grid-area:1/1}
.rail h1{font-size:16px;line-height:24px;padding:0 8px}
.facts{margin:12px 8px 20px}.facts div{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:28px}.facts div+div{border-top:1px solid var(--line)}.facts dt{color:var(--muted)}.facts dd{margin:0;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:2px 10px;text-align:right}
.label{margin:0;padding:0 8px 6px;font-size:12px;line-height:16px;font-weight:500;color:var(--muted)}
.item{display:block;padding:8px;border-radius:6px}.item:hover{background:var(--hover);text-decoration:none}.item.on{background:var(--field)}
.item b{display:block;font-weight:500;color:var(--strong);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.item small{display:block;font-size:12px;line-height:18px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.item code{color:var(--fg)}.item .user{font-weight:400;color:inherit;vertical-align:-3px}
.stage{display:flex;flex-direction:column;gap:48px;min-width:0;padding:20px 24px 64px 40px}
.conv{display:grid;grid-template-columns:minmax(0,760px) minmax(0,260px);justify-content:space-between;column-gap:48px;align-items:start}.conv[hidden]{display:none}.stage>.linemap{max-width:760px}
.main>.meta{margin-top:4px}.main>.timeline:first-child>.day:first-child{margin-top:4px}
.mark{display:inline-block;flex:none;width:20px;height:20px;background:center/contain no-repeat}
.mark-claude{background-image:url("${uri(CLAUDE_MARK)}")}.mark-codex{background-image:url("${uri(CODEX_MARK)}")}.mark-opencode{background:var(--fg);-webkit-mask:url("${uri(OPENCODE_MARK)}") center/contain no-repeat;mask:url("${uri(OPENCODE_MARK)}") center/contain no-repeat}.mark-antigravity{background-image:url("${uri(ANTIGRAVITY_MARK)}")}
.mark.initial{border-radius:50%;background:var(--field);font-size:11px;line-height:20px;font-weight:600;text-align:center;color:var(--muted)}
.meta .mark,.item .mark,.facts .mark{width:14px;height:14px;margin-right:6px;vertical-align:-2px}.meta .mark.initial,.item .mark.initial,.facts .mark.initial{font-size:9px;line-height:14px}.facts .user{font-weight:400}.facts .mark{margin-right:0}
.commit-icon{display:inline-block;flex:none;width:16px;height:16px;background:var(--muted);-webkit-mask:url("${COMMIT}") center/contain no-repeat;mask:url("${COMMIT}") center/contain no-repeat}
.outline{position:sticky;top:20px;padding-left:16px;border-left:1px solid var(--line)}.outline .label{padding:0 0 8px}
.outline a{display:flex;align-items:baseline;gap:8px;padding:4px 8px;margin:0 -8px;border-radius:6px;font-size:13px;line-height:20px}.outline a:hover{background:var(--hover);text-decoration:none}
.o-text{flex:1;min-width:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.outline time{margin-left:auto;font-size:12px;color:var(--muted)}
.o-turn{font-weight:500;color:var(--strong)}.o-run{color:var(--muted)}.o-run .mark{width:14px;height:14px;align-self:center}.o-run .mark.initial{font-size:9px;line-height:14px}
.o-commit{align-items:center!important;color:var(--muted)}.o-commit code{color:var(--fg)}.o-commit .commit-icon{width:14px;height:14px}
.timeline,.items{display:flex;flex-direction:column}
.day{margin:24px 0 0;font-size:12px;line-height:16px;font-weight:500;color:var(--muted)}.conv>.timeline>.day:first-child{margin-top:20px}
.row{display:grid;grid-template-columns:24px minmax(0,1fr);column-gap:12px;margin:18px 0 0}.day+.row{margin-top:10px}.row.grouped{margin-top:8px}
.av{display:flex;justify-content:center;height:24px}.av .mark{margin-top:2px}.face{width:24px;height:24px}.user .face,.item .face{width:16px;height:16px}
.who{display:flex;align-items:baseline;gap:8px;margin:0 0 4px;font-size:12px;line-height:24px;color:var(--muted)}
.who b,.who .user{font-size:13px;font-weight:600;color:var(--strong)}.who a{color:inherit}.row.grouped .who{line-height:16px}
.body{min-width:0}
.md,.withheld{font-size:14px;line-height:22px;overflow-wrap:break-word}
.withheld{margin:0;color:var(--muted)}
.row.person .md,.row.person .withheld{background:var(--bubble);border-radius:6px;padding:8px 12px;overflow-wrap:anywhere;font-weight:500;color:var(--strong)}
.md>*{margin:0}.md>*+*{margin-top:10px}
.md p{text-wrap:pretty}.md b{font-weight:600}
.md h3{font-size:14px;line-height:22px;font-weight:600;color:var(--strong)}.md>*+h3{margin-top:18px}.md>h3+*{margin-top:4px}
.md h3.h1,.md h3.h2{font-size:16px;line-height:24px;letter-spacing:-.01em}.md h3.h4,.md h3.h5,.md h3.h6{font-weight:500}
.md ul,.md ol{padding-left:20px}.md li+li,.md li>ul,.md li>ol{margin-top:2px}.md li::marker{color:var(--muted)}
.md blockquote{border-left:1px solid var(--line);padding-left:12px;color:var(--muted)}.md blockquote>*{margin:0}.md blockquote>*+*{margin-top:8px}
.md hr{border:0;border-top:1px solid var(--line);margin:18px 0}
.md a{text-decoration:underline;text-decoration-color:color-mix(in oklab,currentColor 40%,transparent);text-underline-offset:3px;text-decoration-thickness:1px}.md a:hover{text-decoration-color:currentColor}
.md code{font-size:13px;background:var(--field);border-radius:4px;padding:1px 4px}
.md pre,pre.code{background:var(--field);padding:12px;border-radius:6px;overflow:auto;font-size:12px;line-height:20px;white-space:pre;tab-size:2}
.md pre code,.md td code{font-size:12px;background:none;padding:0}
.table-wrap{overflow:auto;border:1px solid var(--line);border-radius:6px}
.md table{border-collapse:collapse;width:100%;font-size:13px;line-height:20px;text-align:left}
.md th{font-size:12px;font-weight:500;color:var(--muted);border-bottom:1px solid var(--line);padding:6px 12px;white-space:nowrap}
.md td{padding:6px 12px;vertical-align:top}.md tr+tr td{border-top:1px solid var(--line)}
.stamp{margin:0;font-size:12px;line-height:16px;color:var(--muted)}.text>*+*{margin-top:10px}.text>.stamp+*{margin-top:2px}
.clamp>.text{max-height:66px;overflow:hidden}
.row.person .clamp>.text{max-height:82px;padding:8px 12px;background:var(--bubble);border-radius:6px}.row.person .clamp .md,.row.person .clamp .withheld{background:none;border-radius:0;padding:0;margin:0}
.row .clamp.fits>.text,.row .clamp.open>.text{max-height:none}
.clamp .cut{position:relative;overflow:hidden;overflow:clip;overflow-clip-margin:content-box;-webkit-mask:linear-gradient(to top,transparent,#000 22px);mask:linear-gradient(to top,transparent,#000 22px)}
.more{display:block;margin:4px 0 0 -6px;padding:2px 6px;border:0;border-radius:4px;background:none;font:inherit;font-size:12px;line-height:16px;color:var(--muted);cursor:pointer}.more:hover{color:var(--fg);background:var(--hover)}
.clamp.fits>.more{display:none}
.translated{display:flex;flex-direction:column;align-items:flex-start}
details.original{order:1;margin:4px 0 0;max-width:100%}details.original>summary{list-style:none;font-size:12px;color:var(--muted);cursor:pointer;user-select:none}details.original>summary::-webkit-details-marker{display:none}details.original>summary .show,details.original>summary .hide{text-decoration:underline;text-decoration-color:color-mix(in oklab,currentColor 40%,transparent);text-underline-offset:3px}details.original>summary:hover{color:var(--fg)}details.original .hide,details.original[open] .show{display:none}details.original[open] .hide{display:inline}
details.original>.md,.row.person details.original>.md{background:none;border-radius:0;padding:0 0 0 12px;margin:4px 0;border-left:1px solid var(--line);color:var(--muted);font-size:13px;line-height:20px}
.row.person .translated{align-items:stretch}
.row.brief .md,.row.brief .withheld{border-left:1px solid var(--line);padding-left:12px;font-size:13px;line-height:20px;color:var(--muted)}
.row.commit{align-items:center;margin-top:20px;font-size:12px;line-height:24px;color:var(--muted)}.row.commit+.row{margin-top:20px}
.commit .av{align-items:center}.commit code{color:var(--fg);background:var(--field);border-radius:4px;padding:1px 5px}
.made{display:flex;align-items:center;gap:6px}.made::after{content:"";flex:1;height:1px;margin-left:6px;background:var(--line)}
.row.system{margin-top:10px}.row.system+.row.system{margin-top:4px}
.system-icon{display:inline-block;flex:none;width:14px;height:14px;margin-top:5px;background:var(--muted);-webkit-mask:url("${SYSTEM}") center/contain no-repeat;mask:url("${SYSTEM}") center/contain no-repeat}
.sys>summary{display:flex;align-items:baseline;gap:8px;min-height:24px;padding:2px 0;list-style:none;cursor:pointer;font-size:12px;line-height:20px;color:var(--muted)}.sys>summary::-webkit-details-marker{display:none}.sys>summary:hover{color:var(--fg)}
.sys-label{flex:none;font-weight:500}.sys-summary{flex:0 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sys>summary .chevron{align-self:center;width:10px;height:10px}
.sys-text{margin:4px 0 0;padding:8px 12px;border-radius:6px;background:var(--field);font-size:12px;line-height:18px;color:var(--muted);white-space:pre-wrap;overflow-wrap:anywhere;max-height:320px;overflow:auto}
.run{border-radius:6px;background:var(--field);overflow:hidden}
.run>summary{display:flex;align-items:baseline;gap:4px 12px;min-height:32px;padding:5px 12px;list-style:none;cursor:pointer}.run>summary::-webkit-details-marker{display:none}.run>summary:hover{background:var(--hover)}
.run-title{flex:0 1 auto;min-width:0;font-size:13px;font-weight:500;color:var(--strong);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.run-meta{flex:none;margin-left:auto;font-size:12px;color:var(--muted);white-space:nowrap}
.chevron{flex:none;align-self:center;width:12px;height:12px;background:var(--muted);-webkit-mask:url("${CHEVRON}") center/contain no-repeat;mask:url("${CHEVRON}") center/contain no-repeat;transform:rotate(-90deg);transition:transform .2s cubic-bezier(.23,1,.32,1)}details[open]>summary .chevron{transform:rotate(0)}
@media (prefers-reduced-motion:reduce){.chevron{transition:none}}
.run-body{margin:0 4px 4px;padding:2px 12px 14px;border-radius:4px;background:var(--bg)}
.linemap{margin:0}
.linemap>summary{font-size:13px;font-weight:500;color:var(--strong);cursor:pointer}
.linemap ul{list-style:none;margin:8px 0 0;padding:0}
.linemap li{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 12px;min-height:32px;padding:6px 0}.linemap li+li{border-top:1px solid var(--line)}
.turns{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px}
.badge{border-radius:4px;padding:1px 6px;font-size:12px;line-height:16px;background:var(--field)}.badge:hover{background:var(--hover);text-decoration:none}
@media (max-width:1180px){.conv{display:block}.outline{display:none}}
@media (max-width:900px){.wrap{display:block}.wrap::before{display:none}.rail{position:static;max-height:none;padding:16px 8px 12px;border-bottom:1px solid var(--line)}.stage{padding:20px 16px 48px}}
@media (max-width:640px){.run>summary{flex-wrap:wrap}.run-title{flex:1 1 0}.run-meta{order:1;flex-basis:100%;margin-left:0}.bar .crumb:not(.here),.bar .sep{display:none}}
`;
