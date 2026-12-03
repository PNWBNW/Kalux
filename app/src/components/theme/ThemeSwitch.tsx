"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect } from "react";
import { chooseTheme, currentTheme, followTheme } from "./theme";

type Props = {
  // What the button is called when pressing it would turn the page dark, and light.
  toDarkLabel: string;
  toLightLabel: string;
};

// One button that flips between light and dark. Its name says what pressing it will do.
// Both names and both icons are in the markup and the style sheet shows the pair for the
// theme in use, so the name is right from the first paint, before this component loads.
// The button needs script, so it is not shown on a page whose script has not run.
export function ThemeSwitch({ toDarkLabel, toLightLabel }: Props) {
  useEffect(() => followTheme(), []);
  return (
    <button
      type="button"
      onClick={() => chooseTheme(currentTheme() === "dark" ? "light" : "dark")}
      className="needs-script inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-text transition-colors hover:bg-sunk"
    >
      <span className="contents dark:hidden">
        <Moon aria-hidden="true" size={20} strokeWidth={1.75} />
        <span className="sr-only">{toDarkLabel}</span>
      </span>
      <span className="hidden dark:contents">
        <Sun aria-hidden="true" size={20} strokeWidth={1.75} />
        <span className="sr-only">{toLightLabel}</span>
      </span>
    </button>
  );
}
