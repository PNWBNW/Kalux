import { fragmentHref } from "../address/fragment";

// Where asking for a name or a mark, and accepting one, live. Both need an open business account.
// "Ask for your name" may name the name it asks for after "#", read back through core's name rule.

export const MARKS_PATHS = {
  mine: "/mark/",
  askName: "/mark/name/",
  /** "Check a business", the marker's page; the admin's part is on it too. */
  marker: "/mark/check/",
} as const;

/** The key of "Ask for your name"'s address: the name asked for. */
export const ASK_NAME_KEYS = ["name"] as const;

export const askNameHref = (name: string): string => fragmentHref(MARKS_PATHS.askName, { name });
