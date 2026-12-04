// The product's own name, tagline and address. Every page and package takes them from here, so
// the name is written out once.

export const PRODUCT_NAME = "Kalux";
export const PRODUCT_TAGLINE = "Work · Trade · Connect";
/** Where the app is served from: its own web origin, shared with nothing else. */
export const PRODUCT_URL = "https://kalux.hewnaccounting.com";

export const PRODUCT = { name: PRODUCT_NAME, tagline: PRODUCT_TAGLINE, url: PRODUCT_URL } as const;
