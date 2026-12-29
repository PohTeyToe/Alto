import { LogoList } from "alto-ui/kit";
import { BaseUiLogo, NextjsLogo, PnpmLogo, ReactLogo, ShadcnLogo, TailwindLogo, TypescriptLogo, VercelLogo } from "alto-ui/kit/logos";

export default function Stack() {
  return (
    <div style={{ width: "min(420px, 100%)" }}>
      <LogoList
        label="What it is made with"
        items={[
          { title: "Next.js", icon: NextjsLogo, about: "Framework" },
          { title: "React", icon: ReactLogo, color: "light-dark(#087ea4, #58c4dc)", about: "Library" },
          { title: "TypeScript", icon: TypescriptLogo, color: "light-dark(#235a97, #4a94e0)", about: "Language" },
          { title: "Tailwind", icon: TailwindLogo, color: "light-dark(#0284c7, #38bdf8)", about: "Styling" },
          { title: "Base UI", icon: BaseUiLogo, color: "light-dark(#6325d6, #a985ff)", about: "Primitives" },
          { title: "shadcn/ui", icon: ShadcnLogo, about: "Components" },
          { title: "pnpm", icon: PnpmLogo, color: "light-dark(#d96f00, #f69220)", about: "Packages" },
          { title: "Vercel", icon: VercelLogo, about: "Hosting" },
        ]}
      />
    </div>
  );
}
