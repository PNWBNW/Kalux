import { type PostingId, parsePostingId } from "@kalux/core";
import { fragmentHref } from "../address/fragment";

// Where the posting pages live. Each needs a business's open account; editing and closing name the
// posting by its id after "#", read back through core's check before anything is read.

export const POST_PATHS = { new: "/jobs/new/", edit: "/jobs/edit/", close: "/jobs/close/" } as const;

/** The key of an edit or close page's address. */
export const POST_ID_KEYS = ["id"] as const;

export const editHref = (id: PostingId): string => fragmentHref(POST_PATHS.edit, { id });
export const closeHref = (id: PostingId): string => fragmentHref(POST_PATHS.close, { id });

/** The posting id a page's address names, or null when it names none that checks. */
export function postingIdIn(params: Pick<URLSearchParams, "get"> | null): PostingId | null {
  const raw = params?.get("id") ?? null;
  if (raw === null) return null;
  const id = parsePostingId(raw);
  return id.ok ? id.value : null;
}
