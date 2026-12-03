"use client";

import { Menu, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { LogoRow } from "../brand/Logo";
import { ThemeSwitch } from "../theme/ThemeSwitch";
import { StateTag } from "../ui/Tag";

// The top bar: the logo, the links, the theme switch. Below 1024px the links fold into
// a menu that opens under the bar. The button keeps its name and says whether it is
// open through aria-expanded. The menu is a plain disclosure: it holds no focus
// trap, and it closes on Escape, on a choice, on a press outside it, or when focus
// leaves it.

export type HeaderLink = { label: string; href: string };

type Props = {
  links: readonly HeaderLink[];
  homeHref: string;
  labels: {
    home: string;
    nav: string;
    menu: string;
    toDark: string;
    toLight: string;
    // A short state shown beside the logo, such as "Being built". Leave out for none.
    state?: string;
  };
};

export function Header({ links, homeHref, labels }: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg">
      <div className="page flex h-16 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <a href={homeHref} aria-label={labels.home} className="flex min-h-11 shrink-0 items-center rounded-md">
            <LogoRow className="h-8 w-auto sm:h-9" />
          </a>
          {labels.state ? (
            <span className="hidden sm:block">
              <StateTag label={labels.state} />
            </span>
          ) : null}
        </div>

        <nav aria-label={labels.nav} className="flex items-center gap-1">
          <ul className="hidden items-center lg:flex">
            {links.map((link) => (
              <li key={link.label}>
                <a
                  href={link.href}
                  className="inline-flex min-h-11 items-center rounded-md px-3 text-step--1 font-medium text-text transition-colors hover:text-primary hover:underline hover:underline-offset-4"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>

          <ThemeSwitch toDarkLabel={labels.toDark} toLightLabel={labels.toLight} />

          <div
            ref={menu}
            className="lg:hidden"
            onBlur={(event) => {
              // Only when focus moved to something else on the page. A press that moves no
              // focus is handled by the pointer listener above.
              const next = event.relatedTarget;
              if (open && next instanceof Node && !event.currentTarget.contains(next)) setOpen(false);
            }}
          >
            <button
              ref={button}
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => setOpen((was) => !was)}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line-strong px-3 font-semibold text-text transition-colors hover:border-primary"
            >
              {open ? (
                <X aria-hidden="true" size={20} strokeWidth={1.75} />
              ) : (
                <Menu aria-hidden="true" size={20} strokeWidth={1.75} />
              )}
              <span>{labels.menu}</span>
            </button>
            <div
              id={panelId}
              hidden={!open}
              className="absolute inset-x-0 top-full border-b border-line bg-surface shadow-float"
            >
              <ul className="page py-2">
                {links.map((link) => (
                  <li key={link.label} className="border-b border-line last:border-b-0">
                    <a
                      href={link.href}
                      onClick={() => setOpen(false)}
                      className="flex min-h-12 items-center rounded-sm text-step-1 font-medium text-text hover:text-primary"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </nav>
      </div>
    </header>
  );
}
