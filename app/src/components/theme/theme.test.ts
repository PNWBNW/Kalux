import { describe, expect, it } from "vitest";
import { THEME_BOOT_SCRIPT } from "./theme";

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
