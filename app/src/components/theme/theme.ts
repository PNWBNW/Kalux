// The light or dark choice. The theme is the data-theme attribute on <html>; tokens.css
// reads it. It follows the device until the switch is used, and after that the choice is
// remembered on this device. This is the only file in the app that touches localStorage
// (scripts/check_boundaries.py), and all it keeps there is the word "light" or "dark".

export type Theme = "light" | "dark";

const STORAGE_KEY = "kalux:theme";
const DEVICE_DARK = "(prefers-color-scheme: dark)";
const CHANGED = "kalux:themechange";

function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

// The remembered choice, or null when the switch has never been used on this device or
// the browser refuses storage.
export function rememberedTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

export function deviceTheme(): Theme {
  return window.matchMedia(DEVICE_DARK).matches ? "dark" : "light";
}

// The theme the page is showing now.
export function currentTheme(): Theme {
  const value = document.documentElement.dataset.theme;
  return isTheme(value) ? value : "light";
}

// What a server render assumes, before the page knows the device.
export function serverTheme(): Theme {
  return "light";
}

function show(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  window.dispatchEvent(new Event(CHANGED));
}

// The switch was used: show the theme and remember it.
export function chooseTheme(theme: Theme): void {
  show(theme);
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Storage is refused (a private window, a strict setting). The choice still holds
    // until the page is closed.
  }
}

// Calls back whenever the shown theme changes: the switch was used, or the device changed
// its setting while no choice is remembered.
export function watchTheme(onChange: () => void): () => void {
  const media = window.matchMedia(DEVICE_DARK);
  const onDevice = () => {
    if (rememberedTheme() === null) show(deviceTheme());
  };
  window.addEventListener(CHANGED, onChange);
  media.addEventListener("change", onDevice);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    media.removeEventListener("change", onDevice);
  };
}

// Runs in <head> before the first paint, so the page never flashes the wrong theme.
// It is the same rule as above, written out because nothing else has loaded yet.
export const THEME_BOOT_SCRIPT = `(function(){var t=null;try{t=window.localStorage.getItem(${JSON.stringify(
  STORAGE_KEY,
)})}catch(e){}if(t!=="light"&&t!=="dark"){t=window.matchMedia(${JSON.stringify(
  DEVICE_DARK,
)}).matches?"dark":"light"}document.documentElement.dataset.theme=t})()`;
