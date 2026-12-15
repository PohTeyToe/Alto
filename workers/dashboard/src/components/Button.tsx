import type { ComponentProps } from "react";
import { Icon, type IconName } from "./Icon";

type ButtonProps = ComponentProps<"button"> & {
  size?: "sm" | "md" | "lg";
  variant?: "primary" | "secondary" | "ghost";
  icon?: IconName;
  trailingIcon?: IconName;
};

export function Button({ variant = "secondary", size = "md", icon, trailingIcon, className = "", children, ...props }: ButtonProps) {
  return (
    <button type="button" {...props} className={`button button-${variant} button-${size} ${className}`.trim()}>
      {icon && <Icon name={icon} />}
      {children}
      {trailingIcon && <Icon name={trailingIcon} size={14} />}
    </button>
  );
}

type IconButtonProps = ComponentProps<"button"> & {
  label: string;
  size?: "sm" | "md" | "lg";
  icon?: IconName;
};

export function IconButton({ label, size = "md", icon, className = "", children, ...props }: IconButtonProps) {
  return (
    <button type="button" {...props} aria-label={label} className={`icon-button icon-button-${size} ${className}`.trim()}>
      {children ?? (icon && <Icon name={icon} size={size === "sm" ? 14 : size === "lg" ? 18 : 16} />)}
    </button>
  );
}
