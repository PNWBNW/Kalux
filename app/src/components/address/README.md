# The address

Identifiers go after `#` in every link the app builds, never in the path or the query, so a
host's request logs never learn which posting, listing, request, conversation or name a visitor
opened (`docs/ARCHITECTURE.md`, "Identifiers in the address").

| File | What |
|---|---|
| `fragment.ts` | `fragmentHref` (every builder writes through it), `addressOf` (what a page reads), `movedToFragment` (an old link's address in the new form). Pure |
| `useAddress.ts` | The hook a page reads its identifiers with, and `useMoveToFragment`, which replaces an old link's query with the fragment form |
| `fragment.test.ts` | Walks every builder and refuses an identifier in a path or query; scans the app's source for one that writes `?id=`, `?name=`, `?poster=` or `?back=` |

The builders: `postingHref`, `logInFor` and `safeBack` (`jobs/paths.ts`), `listingHref` and
`profileHref` (`directory/paths.ts`), `editHref` and `closeHref` (`post/paths.ts`), `requestHref`
(`requests/copy.ts`), `threadHref` (`messages/copy.ts`).

The pages: one posting, one listing, a profile, editing and closing a posting, a conversation, a
request, and the log-in page's way back (`app/AppShell.tsx`). Each calls `useAddress` inside a
Suspense boundary (the hook calls the router's `useSearchParams`, which a static export renders in
the browser only) and keys its body by the identifier, so another item named in the fragment
starts the body afresh.

`useAddress` reads `window.location` and follows three kinds of change without a reload: an edit
of the address bar (`hashchange`), Back and Forward (`popstate`), and the router's own navigation
to the same page with another fragment, which changes the address after rendering: the router
hands out a new `useSearchParams()` object on every change of address, and the hook reads the
address again once that render is done.
