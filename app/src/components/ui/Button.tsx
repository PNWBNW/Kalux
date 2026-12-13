import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";

// The four buttons from docs/design/DESIGN.md. Primary is the main action, accent is the one salmon
// button a screen may have, secondary is an outline, quiet is text alone. All are at
// least 44px tall. The label says what happens.

export type ButtonVariant = "primary" | "accent" | "secondary" | "quiet";
export type ButtonSize = "medium" | "large";

const BASE =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-md font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-hover",
  accent: "bg-accent text-on-accent hover:bg-accent-hover",
  secondary: "border border-line-strong bg-transparent text-text hover:border-primary hover:text-primary",
  quiet: "bg-transparent text-primary hover:underline underline-offset-4",
};

const SIZE: Record<ButtonSize, string> = {
  medium: "min-h-11 px-5 text-step-0",
  large: "min-h-13 px-6 text-step-1",
};

export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "medium", extra = ""): string {
  return `${BASE} ${VARIANT[variant]} ${SIZE[size]} ${extra}`.trim();
}

type Common = { variant?: ButtonVariant; size?: ButtonSize; children: ReactNode };

export function Button({
  variant,
  size,
  className,
  type = "button",
  ...rest
}: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={buttonClass(variant, size, className)} {...rest} />;
}

// The same look on a link, for an action that goes somewhere.
export function ButtonLink({
  variant,
  size,
  className,
  ...rest
}: Common & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a className={buttonClass(variant, size, className)} {...rest} />;
}
