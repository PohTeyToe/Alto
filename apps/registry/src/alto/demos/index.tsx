// The demos as the page shows them, each with its code.
import type { ComponentType } from "react";
import type { Drawn } from "../../../../kit/src/components";
import { DEMOS } from "./list";

const RUN = import.meta.glob<ComponentType>(["./*.tsx", "!./index.tsx"], { eager: true, import: "default" });
const CODE = import.meta.glob<string>(["./*.tsx", "!./index.tsx"], { eager: true, import: "default", query: "?raw" });

export const DEMOS_DRAWN: Drawn = Object.fromEntries(DEMOS.map(([file]) => [file, { Example: RUN[`./${file}.tsx`]!, code: CODE[`./${file}.tsx`]!.trimEnd() }]));
