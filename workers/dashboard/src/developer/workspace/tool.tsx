import { type ComponentProps } from "react";
import { IconButton } from "../../components/button";
import { Icon, type IconName } from "../../components/icon";

/** A 28px tool in a bar: an icon, its name as a tooltip. */
export function Tool({ icon, label, ...props }: { icon: IconName; label: string } & ComponentProps<"button">) {
  return (
    <IconButton label={label} tip={label} {...props} className={`dev-tool [.dev_&]:w-7 [.dev_&]:h-7 [.dev_&[aria-pressed='true']]:bg-accent [.dev_&[aria-pressed='true']]:text-foreground ${props.className ?? ""}`.trim()}>
      <Icon name={icon} />
    </IconButton>
  );
}
