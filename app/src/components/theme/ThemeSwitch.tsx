"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { chooseTheme, currentTheme, serverTheme, watchTheme } from "./theme";

type Props = {
  // What the button is called when pressing it would turn the page dark, and light.
  toDarkLabel: string;
  toLightLabel: string;
};

// One button that flips between light and dark. Its name says what pressing it will do.
export function ThemeSwitch({ toDarkLabel, toLightLabel }: Props) {
  const theme = useSyncExternalStore(watchTheme, currentTheme, serverTheme);
  const next = theme === "dark" ? "light" : "dark";
  const label = next === "dark" ? toDarkLabel : toLightLabel;
  const Icon = next === "dark" ? Moon : Sun;
  return (
    <button
      type="button"
      onClick={() => chooseTheme(next)}
      aria-label={label}
      title={label}
      className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-text transition-colors hover:bg-sunk"
    >
      <Icon aria-hidden="true" size={20} strokeWidth={1.75} />
    </button>
  );
}
