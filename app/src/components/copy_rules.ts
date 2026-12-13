// The rules every page's words follow, shared by the landing page's test and the app's
// (docs/design/DESIGN.md, Voice). Tests only; nothing shipped imports this file.

/** The em dash, written as a code so this file holds none. */
export const EM_DASH = String.fromCharCode(0x2014);

/**
 * The salmon and the river are the visitor's strength, never prey. No word from fishing,
 * anywhere a visitor or a search engine can read.
 */
export const FISHING: readonly RegExp[] = [
  /\bcatch(es|ing)?\b/,
  /\bcaught\b/,
  /\bhook(s|ed|ing)?\b/,
  /\bbait(s|ed|ing)?\b/,
  /\blur(e|es|ed|ing)\b/,
  /\bnet(s|ted|ting)?\b/,
  /\breel(s|ed|ing)?\b/,
  /\bcast(s|ing)?\b/,
  /\btackl(e|es|ed|ing)\b/,
  /\bangl(e|es|ed|er|ers|ing)\b/,
  /\bland(s|ed|ing)? (a|the|that|your) job\b/,
  /\bschool of\b/,
  /\bplenty of fish\b/,
  /phish/,
  /\bfish(es|ed|ing|ery)?\b/,
  /\bprey\b/,
];

/** Every string in a copy module. A "key" is a name the code uses, not a word on the page. */
export function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([name, inner]) => (name === "key" ? [] : strings(inner)));
  }
  return [];
}

/** The text a page shows, with tags removed and entities read back. */
export function readable(markup: string): string {
  return markup
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<svg[\s\S]*?<\/svg>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ");
}

/** What a page says to a screen reader or in a tooltip. */
export function spoken(markup: string): string[] {
  return [...markup.matchAll(/\s(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((match) => match[1] ?? "");
}
