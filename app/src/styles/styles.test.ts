import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The style rules that can be checked without a browser: the ones a page depends on
// when its script has not run, and the measures docs/design/DESIGN.md sets.

function read(path: string): string {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
}

const tokens = read("./tokens.css");
const globals = read("../app/globals.css");

// The declarations of the first rule that starts with this selector.
function declarations(css: string, selector: string): Map<string, string> {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  const pairs = body
    .split(";")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()] as const);
  return new Map(pairs);
}

describe("the dark theme", () => {
  const light = declarations(tokens, ":root");
  const chosen = declarations(tokens, ':root[data-theme="dark"]');
  const media = tokens.slice(tokens.indexOf("@media (prefers-color-scheme: dark)"));
  const device = declarations(media, ":root:not([data-theme])");

  it("applies on a dark device when no theme has been set, so it needs no script", () => {
    expect(tokens).toContain("@media (prefers-color-scheme: dark)");
    expect(device.size).toBeGreaterThan(20);
    expect(device.get("--bg")).toBe(chosen.get("--bg"));
  });

  it("has the same values whether the page or the device chose it", () => {
    expect([...device]).toEqual([...chosen]);
  });

  it("only changes tokens the light theme defines", () => {
    for (const name of chosen.keys()) expect(light.has(name), name).toBe(true);
  });
});

describe("a page whose script has not run", () => {
  const fallback = globals.slice(globals.indexOf(":root:not([data-theme]) .needs-script"));

  it("does not show the controls that need script", () => {
    expect(fallback).toMatch(/^:root:not\(\[data-theme\]\) \.needs-script \{ display: none; \}/);
  });

  it("lays the menu's links out under the top bar below 1024px", () => {
    expect(fallback).toMatch(/@media \(max-width: 1023\.98px\) \{[\s\S]*:root:not\(\[data-theme\]\) \.nav-panel \{ display: block; position: static;/);
    expect(fallback).toMatch(/:root:not\(\[data-theme\]\) \.site-header \{ position: static; \}/);
  });

  it("shuts the menu with a style rule the fallback can undo, not with the hidden attribute", () => {
    expect(globals).toContain('.nav-panel[data-open="false"] { display: none; }');
    const menu = read("../components/layout/PhoneMenu.tsx");
    expect(menu).toContain("data-open={menu.open}");
    expect(menu).not.toMatch(/\shidden=\{/);
  });

  it("keeps these rules outside the layers, where they win over utility classes", () => {
    const layers = [...globals.matchAll(/@layer \w+ \{/g)].map((match) => match.index);
    expect(globals.indexOf(":root:not([data-theme]) .needs-script")).toBeGreaterThan(Math.max(...layers));
  });
});

describe("the measures from docs/design/DESIGN.md", () => {
  const rem = (pattern: RegExp) => Number(pattern.exec(globals)?.[1]);

  it("never uses the framework's own max-w-prose, which is wider than 70 characters", () => {
    expect(globals).not.toContain("--container-prose");
    const used: string[] = [];
    const walk = (folder: string) => {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const path = `${folder}/${entry.name}`;
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx$/.test(entry.name) && !entry.name.includes(".test.") && readFileSync(path, "utf8").includes("max-w-prose")) {
          used.push(path);
        }
      }
    };
    walk(fileURLToPath(new URL("..", import.meta.url)));
    expect(used).toEqual([]);
  });

  it("keeps text columns narrow enough for lines under 70 characters", () => {
    // A line of narrow letters runs up to 2.3 characters to the rem at 16px, and 2.1 at the 18px
    // lead size.
    expect(rem(/--container-text: ([\d.]+)rem/)).toBeLessThanOrEqual(30);
    expect(rem(/--container-lead: ([\d.]+)rem/)).toBeLessThanOrEqual(33);
  });

  it("sets sections 64px apart on a phone and 96px on a wide screen", () => {
    const phone = rem(/\.section \{ padding-block: ([\d.]+)rem; \}/);
    const wide = rem(/@media \(min-width: 1024px\) \{ \.section \{ padding-block: ([\d.]+)rem; \} \}/);
    expect(phone * 2 * 16).toBe(64);
    expect(wide * 2 * 16).toBe(96);
  });
});
