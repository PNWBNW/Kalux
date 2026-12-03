// The light or dark choice. The theme is the data-theme attribute on <html>; tokens.css
// reads it. It follows the device until the switch is used, and after that the choice is
// remembered on this device. This is the only file in the app that touches localStorage
// (scripts/check_boundaries.py), and all it keeps there is the word "light" or "dark".
//
// A page whose script has not run has no data-theme at all. tokens.css and globals.css
// read that too: the device's own setting picks the colours, and the controls that
// need script are not shown.

export type Theme = "light" | "dark";

const STORAGE_KEY = "kalux:theme";
const DEVICE_DARK = "(prefers-color-scheme: dark)";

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
  return isTheme(value) ? value : deviceTheme();
}

// The browser's own bar takes the page's background. Its two tags in <head> follow the
// device, so after a choice that differs from the device both are set to the colour shown.
function paintBrowserBar(): void {
  const background = window.getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  if (!background) return;
  for (const tag of document.querySelectorAll('meta[name="theme-color"]')) {
    tag.setAttribute("content", background);
  }
}

function show(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  paintBrowserBar();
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

// Keeps the shown theme right for as long as the page is open. Returns how to stop.
//   - At the start: settles the theme if the script in <head> did not, and colours the
//     browser's bar to match.
//   - The device changes its setting: followed, unless a choice is remembered.
//   - The switch is used in another tab: this tab follows it.
export function followTheme(): () => void {
  show(rememberedTheme() ?? currentTheme());

  const media = window.matchMedia(DEVICE_DARK);
  const onDevice = () => {
    if (rememberedTheme() === null) show(deviceTheme());
  };
  const onStorage = (event: StorageEvent) => {
    // A null key means the whole store was cleared.
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    show(isTheme(event.newValue) ? event.newValue : deviceTheme());
  };
  media.addEventListener("change", onDevice);
  window.addEventListener("storage", onStorage);
  return () => {
    media.removeEventListener("change", onDevice);
    window.removeEventListener("storage", onStorage);
  };
}

// Runs in <head> before the first paint, so the page never flashes the wrong theme.
// It is the same rule as above, written out because nothing else has loaded yet.
export const THEME_BOOT_SCRIPT = `(function(){var t=null;try{t=window.localStorage.getItem(${JSON.stringify(
  STORAGE_KEY,
)})}catch(e){}if(t!=="light"&&t!=="dark"){t=window.matchMedia(${JSON.stringify(
  DEVICE_DARK,
)}).matches?"dark":"light"}document.documentElement.dataset.theme=t})()`;
