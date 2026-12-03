import { afterEach, describe, expect, it, vi } from "vitest";
import { THEME_BOOT_SCRIPT, chooseTheme, currentTheme, followTheme } from "./theme";

// The script that runs before the first paint, run here against a stand-in browser.

type Fake = { stored: string | null | Error; deviceDark: boolean };

function boot({ stored, deviceDark }: Fake): string | undefined {
  const dataset: { theme?: string } = {};
  const window = {
    localStorage: {
      getItem() {
        if (stored instanceof Error) throw stored;
        return stored;
      },
    },
    matchMedia: (query: string) => ({ matches: query.includes("dark") && deviceDark }),
  };
  const document = { documentElement: { dataset } };
  new Function("window", "document", THEME_BOOT_SCRIPT)(window, document);
  return dataset.theme;
}

describe("the theme before first paint", () => {
  it("follows the device when nothing is remembered", () => {
    expect(boot({ stored: null, deviceDark: true })).toBe("dark");
    expect(boot({ stored: null, deviceDark: false })).toBe("light");
  });

  it("keeps a remembered choice over the device", () => {
    expect(boot({ stored: "light", deviceDark: true })).toBe("light");
    expect(boot({ stored: "dark", deviceDark: false })).toBe("dark");
  });

  it("ignores anything remembered that is not a theme", () => {
    expect(boot({ stored: "sepia", deviceDark: true })).toBe("dark");
  });

  it("still picks a theme when the browser refuses storage", () => {
    expect(boot({ stored: new Error("blocked"), deviceDark: true })).toBe("dark");
    expect(boot({ stored: new Error("blocked"), deviceDark: false })).toBe("light");
  });
});

// The rest of the module, run against a stand-in for the page once it is open.

const KEY = "kalux:theme";
const BACKGROUND = { light: "#f5efe0", dark: "#101b25" };

type Listener = (event: { key: string | null; newValue: string | null }) => void;

function open({ stored = null, deviceDark = false, shown }: { stored?: string | null; deviceDark?: boolean; shown?: string }) {
  const store = new Map<string, string>();
  if (stored) store.set(KEY, stored);
  const dataset: { theme?: string } = shown ? { theme: shown } : {};
  const onStorage = new Set<Listener>();
  const onDevice = new Set<() => void>();
  const media = {
    matches: deviceDark,
    addEventListener: (_: string, listener: () => void) => onDevice.add(listener),
    removeEventListener: (_: string, listener: () => void) => onDevice.delete(listener),
  };
  // The two tags for the browser's bar, as the page is served: one for each device setting.
  const bars = [BACKGROUND.light, BACKGROUND.dark].map((content) => ({
    content,
    setAttribute(_: string, value: string) {
      this.content = value;
    },
  }));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    },
    matchMedia: () => media,
    addEventListener: (_: string, listener: Listener) => onStorage.add(listener),
    removeEventListener: (_: string, listener: Listener) => onStorage.delete(listener),
    getComputedStyle: () => ({
      getPropertyValue: () => ` ${dataset.theme === "dark" ? BACKGROUND.dark : BACKGROUND.light} `,
    }),
  });
  vi.stubGlobal("document", { documentElement: { dataset }, querySelectorAll: () => bars });
  return {
    store,
    bars,
    shown: () => dataset.theme,
    otherTab(key: string | null, newValue: string | null) {
      for (const listener of onStorage) listener({ key, newValue });
    },
    deviceTurns(dark: boolean) {
      media.matches = dark;
      for (const listener of onDevice) listener();
    },
    listening: () => onStorage.size + onDevice.size,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("the theme while the page is open", () => {
  it("shows a choice, remembers it, and colours the browser's bar to match", () => {
    const page = open({ shown: "light" });
    chooseTheme("dark");
    expect(page.shown()).toBe("dark");
    expect(page.store.get(KEY)).toBe("dark");
    expect(page.bars.map((bar) => bar.content)).toEqual([BACKGROUND.dark, BACKGROUND.dark]);
    chooseTheme("light");
    expect(page.bars.map((bar) => bar.content)).toEqual([BACKGROUND.light, BACKGROUND.light]);
  });

  it("colours the browser's bar at the start when the remembered theme is not the device's", () => {
    const page = open({ stored: "dark", deviceDark: false, shown: "dark" });
    followTheme();
    expect(page.bars.map((bar) => bar.content)).toEqual([BACKGROUND.dark, BACKGROUND.dark]);
  });

  it("settles the theme itself when the script in <head> did not run", () => {
    const remembered = open({ stored: "dark", deviceDark: false });
    followTheme();
    expect(remembered.shown()).toBe("dark");
    const fresh = open({ deviceDark: true });
    expect(currentTheme()).toBe("dark");
    followTheme();
    expect(fresh.shown()).toBe("dark");
  });

  it("follows a choice made in another tab", () => {
    const page = open({ shown: "light" });
    followTheme();
    page.otherTab(KEY, "dark");
    expect(page.shown()).toBe("dark");
    page.otherTab("something-else", "light");
    expect(page.shown()).toBe("dark");
    // The other tab cleared its storage: back to the device.
    page.otherTab(null, null);
    expect(page.shown()).toBe("light");
  });

  it("follows the device only while no choice is remembered", () => {
    const page = open({ shown: "light" });
    followTheme();
    page.deviceTurns(true);
    expect(page.shown()).toBe("dark");
    chooseTheme("light");
    page.deviceTurns(false);
    page.deviceTurns(true);
    expect(page.shown()).toBe("light");
  });

  it("stops listening when asked", () => {
    const page = open({ shown: "light" });
    const stop = followTheme();
    expect(page.listening()).toBe(2);
    stop();
    expect(page.listening()).toBe(0);
  });
});
