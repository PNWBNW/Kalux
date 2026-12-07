import { describe, expect, it } from "vitest";
import { isInvisible, textProblems } from "./text";

const line = { maxBytes: 200, required: true, multiline: false };
const block = { maxBytes: 200, required: true, multiline: true };
const refused = (text: string, rule = line) => textProblems("f", "F", text, rule)[0]?.code === "bad_characters";

describe("variation selectors and the other default-ignorable code points", () => {
  it("refuses a variation selector inside a word, so 'Kal' and 'ux' cannot pass for one word", () => {
    for (const vs of ["︀", "︎", "️", "\u{E0100}", "\u{E01EF}"]) {
      expect(refused(`Kal${vs}ux`), vs.codePointAt(0)?.toString(16)).toBe(true);
      expect(refused(`Kal${vs}ux\nnext line`, block), vs.codePointAt(0)?.toString(16)).toBe(true);
    }
  });

  it("refuses one at the start, at the end of a word, after a space, or twice in a row", () => {
    for (const text of ["️Kalux", "Kalux️", "Kalux ️", "❤️️", "❤︎️", "葛\u{E0100}\u{E0101}"]) expect(refused(text), text).toBe(true);
  });

  it("refuses one that would split a run of digits, and keeps a keycap", () => {
    expect(refused("Call 555️1234")).toBe(true);
    expect(refused("Call 555︎1234")).toBe(true);
    expect(refused("Call 1️")).toBe(true);
    // Keycap one, keycap hash, keycap star.
    expect(textProblems("f", "F", "Step 1️⃣ then #️⃣ and *️⃣", line)).toEqual([]);
  });

  it("keeps the selectors where they change the character before them", () => {
    const kept = [
      "Thanks ❤️", // a heart in emoji style
      "❤︎", // the same heart in text style
      "\u{1F3F3}️‍\u{1F308}", // a rainbow flag: a selector inside a joined emoji
      "ℹ️ info", // the information sign, which Unicode files as a letter
      "©️ 2026",
      "葛\u{E0100}城市", // a Han ideograph with an ideographic variation selector
      "≨︀", // a mathematical symbol's standardized variant
    ];
    for (const text of kept) expect(textProblems("f", "F", text, line), text).toEqual([]);
  });

  it("refuses the ideographic selectors after anything but a Han ideograph, and U+FE00 after an ASCII symbol or a letter", () => {
    for (const text of ["a\u{E0100}", "❤\u{E0100}", "<︀", "e︀", "а︀"]) expect(refused(text), text).toBe(true);
  });

  it("refuses the default-ignorable code points that were let through before", () => {
    for (const c of [0x2065, 0xfff0, 0xfff8, 0x1bca0, 0x1bca3, 0x1d173, 0x1d17a, 0xe0080, 0xe01f0, 0xe0fff]) {
      expect(isInvisible(c), c.toString(16)).toBe(true);
      expect(refused(`a${String.fromCodePoint(c)}b`), c.toString(16)).toBe(true);
    }
  });

  it("refuses every code point this engine marks Default_Ignorable_Code_Point, except where a script or emoji needs it", () => {
    const ignorable = /^\p{Default_Ignorable_Code_Point}$/u;
    for (let c = 0; c <= 0x10ffff; c++) {
      if (c >= 0xd800 && c <= 0xdfff) continue;
      const ch = String.fromCodePoint(c);
      if (!ignorable.test(ch)) continue;
      // Between two ASCII letters, as in "Kal?ux", each one is refused.
      expect(refused(`Kal${ch}ux`), c.toString(16)).toBe(true);
      // Anywhere else too (here between two hearts), except the joiners, the variation selectors and the tags, each kept by its own rule.
      const contextual = c === 0x200c || c === 0x200d || (c >= 0xfe00 && c <= 0xfe0f) || (c >= 0xe0020 && c <= 0xe007f) || (c >= 0xe0100 && c <= 0xe01ef);
      if (!contextual) expect(refused(`\u2764${ch}\u2764`), c.toString(16)).toBe(true);
    }
  });
});
