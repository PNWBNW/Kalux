import { describe, expect, it } from "vitest";
import { CURRENCIES, CURRENCIES_ACCEPTED, CURRENCIES_OFFERED, CURRENCY_UNITS, currencyFits, currencyName, formatAmount, isAcceptedCurrency } from "./currency";
import { PAY_TYPES } from "./vocabulary";

describe("the currency code table", () => {
  it("gives the codes fixed for good: 0 none, 1 US dollars, 2 USDCx, the rest held", () => {
    expect(CURRENCIES.entries.map((e) => [e.code, e.key])).toEqual([
      [0, "none"],
      [1, "usd"],
      [2, "usdcx"],
    ]);
    for (let code = 3; code <= 255; code++) expect(CURRENCIES.byCode(code)).toBeUndefined();
  });

  it("names each currency's smallest unit", () => {
    expect(CURRENCY_UNITS.usd).toEqual({ decimals: 2, unit: "cents" });
    expect(CURRENCY_UNITS.usdcx.decimals).toBe(6);
  });

  it("accepts and offers US dollars only, for now", () => {
    expect(CURRENCIES_ACCEPTED).toEqual(["usd"]);
    expect(CURRENCIES_OFFERED).toEqual(["usd"]);
    expect(isAcceptedCurrency("usd")).toBe(true);
    for (const c of ["none", "usdcx", "eur", 1, null, undefined]) expect(isAcceptedCurrency(c)).toBe(false);
  });
});

describe("currencyFits, the programs' rule", () => {
  it("takes currency 0 with pay not shown and 1 with pay shown", () => {
    expect(currencyFits(0, 0)).toBe(true);
    for (const type of PAY_TYPES.entries.filter((e) => e.code !== 0)) expect(currencyFits(type.code, 1)).toBe(true);
  });

  it("refuses everything else", () => {
    expect(currencyFits(0, 1)).toBe(false);
    expect(currencyFits(0, 2)).toBe(false);
    expect(currencyFits(1, 0)).toBe(false);
    expect(currencyFits(1, 2)).toBe(false);
    expect(currencyFits(1, 3)).toBe(false);
    expect(currencyFits(1, 255)).toBe(false);
    expect(currencyFits(1, -1)).toBe(false);
    expect(currencyFits(1, 1.5)).toBe(false);
  });
});

describe("formatAmount", () => {
  it("shows US dollars with cents only when there are some", () => {
    expect(formatAmount("usd", 2500)).toBe("$25");
    expect(formatAmount("usd", 2550)).toBe("$25.50");
    expect(formatAmount("usd", 5)).toBe("$0.05");
    expect(formatAmount("usd", 0)).toBe("$0");
    expect(formatAmount("usd", 4_200_000)).toBe("$42,000");
    expect(formatAmount("usd", Number.MAX_SAFE_INTEGER)).toBe("$90,071,992,547,409.91");
  });

  it("shows USDCx with as many decimals as it needs", () => {
    expect(formatAmount("usdcx", 1_000_000)).toBe("1 USDCx");
    expect(formatAmount("usdcx", 12_500_000)).toBe("12.5 USDCx");
    expect(formatAmount("usdcx", 1)).toBe("0.000001 USDCx");
    expect(formatAmount("usdcx", 1_234_000_000)).toBe("1,234 USDCx");
  });

  it("throws on something that is not an amount", () => {
    for (const v of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) expect(() => formatAmount("usd", v)).toThrow();
  });

  it("names the currency", () => {
    expect(currencyName("usd")).toBe("US dollars");
    expect(currencyName("usdcx")).toBe("USDCx");
  });
});
