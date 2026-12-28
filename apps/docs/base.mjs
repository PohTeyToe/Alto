#!/usr/bin/env node
// node apps/docs/base.mjs <a checkout of Base>: Docs' copy of the Base design system (github.com/aiellie/base), in
// src/base/. Base is an app that holds its components, not a package, so Docs keeps the ones it draws with:
//
//   - PARTS and every file they import, as they are in Base's src/components.
//   - Icon.tsx with only the glyphs those files and Docs' own (src/*.tsx) name, so the bundle carries no others.
//   - base.css: Base's Alto tokens (the --os-* and --font-os-* of its tokens.css) and the rules of its appos.css (its name in Base) whose
//     classes those files use. Docs' src/styles.css loads it after UI SDK's layer.css, as Base's main.tsx does.
//
//   - ALTO's changes to those files: where Docs needs its copy to differ from Base.
//
// Run it again when Base changes or Docs needs another part (add it to PARTS). src/base is never edited by hand: a change
// goes in ALTO, or in Base.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const PARTS = ["DocEditor.tsx", "DocTopBar.tsx", "DocOutline.tsx"];

// What Docs changes in a file, as [Base's words, Docs' words]: Enter and Esc go by alto-ui/keys, so Enter works while macOS
// finishes a word. Base has no alto-ui. Each must be found exactly once, or the copy stops before it writes anything:
// Base changed there, so look again at what Docs needs.
const KEYS = ["from 'react';\n", "from 'react';\nimport { commitFirst, composing, escapes } from 'alto-ui/keys';\n"];
const COMPOSING = ["if (event.nativeEvent.isComposing) return;", "if (composing(event)) return;"];
const ALTO = {
  "DocEditor.tsx": [
    KEYS,
    COMPOSING,
    ["if (event.key === 'Enter') {\n", "if (event.key === 'Enter') {\n        if (commitFirst(event)) return;\n"],
    ["if (event.key === 'Escape') {", "if (escapes(event)) {"],
    ["block.type !== 'code') {\n", "block.type !== 'code') {\n      if (commitFirst(event)) return;\n"],
    ["if (event.key !== 'Enter') return;", "if (event.key !== 'Enter' || composing(event) || commitFirst(event)) return;"],
  ],
  "DocTopBar.tsx": [
    KEYS,
    COMPOSING,
    ["if (event.key === 'Enter') {\n", "if (event.key === 'Enter') {\n            if (commitFirst(event)) return;\n"],
    ["else if (event.key === 'Escape') {", "else if (escapes(event)) {"],
  ],
  // What someone else writes in the words a person is in: their caret stays, and a word being composed isn't touched.
  "shared/docEditable.tsx": [
    [
`import { createElement, useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent, type Ref } from 'react';
`,
`import { createElement, useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent, type Ref } from 'react';
import { carried, lay } from 'alto-ui/lay';
`,
    ],
    [
`  useLayoutEffect(() => {
    const el = ref.current;
    if (el && el.textContent !== value) el.textContent = value;
  }, [value]);
`,
`  /* What the element shows: \`value\`, but for a word being composed, when what someone else writes waits. */
  const shown = useRef(value);
  const composing = useRef(false);
  const show = () => {
    const el = ref.current;
    if (!el || composing.current) return;
    const was = el.textContent ?? '';
    shown.current = value;
    if (was === value) return;
    const selection = window.getSelection();
    const inside = selection?.rangeCount && el.contains(selection.anchorNode) && el.contains(selection.focusNode) ? selection.getRangeAt(0) : null;
    const before = (node: Node, offset: number) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.setEnd(node, offset);
      return carried(was, value, range.toString().length);
    };
    const places = inside && [before(inside.startContainer, inside.startOffset), before(inside.endContainer, inside.endOffset)];
    el.textContent = value;
    /* The caret stays where it is in the words. */
    const words = el.firstChild ?? el;
    if (places) selection?.setBaseAndExtent(words, places[0], words, places[1]);
  };
  useLayoutEffect(show, [value]);
`,
    ],
    [
`      onChange?.(text);
    },
`,
`      const words = shown.current === value ? text : lay(shown.current, text, value).text;
      shown.current = text;
      onChange?.(words);
    },
    onCompositionStart: () => (composing.current = true),
    onCompositionEnd: () => {
      composing.current = false;
      show();
    },
`,
    ],
  ],
};

const base = process.argv[2] && resolve(process.argv[2]);
if (!base || !existsSync(join(base, "src/components/DocEditor.tsx"))) {
  console.error("base: node apps/docs/base.mjs <a checkout of Base>");
  process.exit(1);
}
const from = join(base, "src/components");
const app = import.meta.dirname;
const to = join(app, "src/base");

// The parts and what they import, by path under src/components.
const files = new Map();
function take(file) {
  if (files.has(file)) return;
  const source = readFileSync(join(from, file), "utf8");
  files.set(file, source);
  for (const [, path] of source.matchAll(/from '(\.[^']+)'/g)) {
    const target = relative(from, resolve(from, dirname(file), path));
    take([".tsx", ".ts"].map((ext) => target + ext).find((name) => existsSync(join(from, name))) ?? target);
  }
}
PARTS.forEach(take);

for (const [file, changes] of Object.entries(ALTO)) {
  let source = files.get(file);
  for (const [was, now] of changes) {
    const found = source?.split(was) ?? [];
    if (found.length !== 2) {
      console.error(`base: ${file} has this ${Math.max(0, found.length - 1)} times, not once, so Docs' change to it (ALTO in base.mjs) can't go in:\n${was}`);
      process.exit(1);
    }
    source = found.join(now);
  }
  files.set(file, source);
}

const own = readdirSync(join(app, "src")).filter((name) => name.endsWith(".tsx")).map((name) => readFileSync(join(app, "src", name), "utf8"));
const sources = [...[...files].filter(([file]) => file !== "Icon.tsx").map(([, source]) => source), ...own].join("\n");

// Icon.tsx: Base's, with its ICONS map cut down to the names the sources hold as strings.
const icon = files.get("Icon.tsx");
const map = icon.slice(icon.indexOf("const ICONS = {"), icon.indexOf("} satisfies"));
const named = new Set([...sources.matchAll(/['"]([a-z0-9-]+)['"]/g)].map(([, name]) => name));
const glyphs = [...map.matchAll(/(?:'([a-z0-9-]+)'|\b([a-z0-9]+)): (\w+Icon)\b/g)].map(([, quoted, bare, glyph]) => [quoted ?? bare, glyph]).filter(([name]) => named.has(name));
files.set(
  "Icon.tsx",
  `import { createElement, type CSSProperties } from 'react';
import type { IconSvgElement } from '@hugeicons/react';
import { ${glyphs.map(([, glyph]) => glyph).join(", ")} } from '@hugeicons/core-free-icons';
import { cx } from './shared/cx';

/* The glyphs Docs' parts name, by Hugeicons name. apps/docs/base.mjs picks them from Base's map. */
const ICONS = {
${glyphs.map(([name, glyph]) => `  '${name}': ${glyph},`).join("\n")}
${icon.slice(icon.indexOf("} satisfies"))}`,
);

// base.css: a rule stays when every os- class its selector names is one the sources use ('os-btn-' there, built up
// with a variant, is every class that starts so). A rule on no class is Alto's reset for all of them.
const classes = new Set(sources.match(/\bos-[a-z0-9-]+/g));
const prefixes = [...classes].filter((name) => name.endsWith("-"));
const used = (name) => classes.has(name) || prefixes.some((prefix) => name.startsWith(prefix));
const stays = (selector) => {
  const names = selector.match(/\.os-[a-z0-9-]+/g);
  return names ? names.every((name) => used(name.slice(1))) : selector.includes('[class^="os-"]');
};

/** A stylesheet's statements at its top level: [what comes before the block, the block's inside]. */
function statements(css) {
  const out = [];
  let depth = 0;
  let start = 0;
  let open = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{" && depth++ === 0) open = i;
    else if (css[i] === "}" && --depth === 0) {
      out.push([css.slice(start, open).trim(), css.slice(open + 1, i).trim()]);
      start = i + 1;
    }
  }
  return out;
}

const rules = [];
const keyframes = [];
for (const [prelude, body] of statements(readFileSync(join(base, "src/styles/appos.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""))) {
  if (prelude.startsWith("@keyframes")) keyframes.push([prelude, body]);
  else if (prelude.startsWith("@")) {
    const inner = statements(body).filter(([selector]) => stays(selector));
    if (inner.length) rules.push(`${prelude} { ${inner.map(([selector, block]) => `${selector} { ${block} }`).join(" ")} }`);
  } else if (stays(prelude)) rules.push(`${prelude} { ${body} }`);
}
const kept = rules.join("\n");
const moves = keyframes.filter(([prelude]) => new RegExp(`\\b${prelude.split(/\s+/)[1]}\\b`).test(kept)).map(([prelude, body]) => `${prelude} { ${body.replace(/\s+/g, " ")} }`);
const tokens = readFileSync(join(base, "src/styles/tokens.css"), "utf8").split("\n").filter((line) => /^\s*--(os|font-os)-/.test(line));

rmSync(to, { recursive: true, force: true });
for (const [file, source] of files) {
  mkdirSync(dirname(join(to, file)), { recursive: true });
  writeFileSync(join(to, file), source);
}
writeFileSync(
  join(to, "base.css"),
  `/* Base's Alto look, for the parts in this folder: its tokens, then its rules. Made by apps/docs/base.mjs. */
:root {
${tokens.join("\n")}
}
${kept}
${moves.join("\n")}
`,
);
console.log(`base: ${files.size} files, ${glyphs.length} glyphs, ${rules.length} rules, in ${relative(process.cwd(), to)}`);
