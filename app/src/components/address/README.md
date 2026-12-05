# The address

Identifiers go after `#` in every link the app builds, never in the path or the query, so the
site's host never learns from its request logs which posting, listing, request, conversation or
name a visitor opened. The explorer still sees each key a page reads (`docs/ARCHITECTURE.md`,
"Names are keys, not a directory", and "Identifiers in the address").

| File | What |
|---|---|
| `fragment.ts` | `fragmentHref` (every builder writes through it) and `addressOf` (what a page reads: the fragment, and nothing of the query). Pure |
| `useAddress.ts` | `useAddress`, which a page reads its identifiers with, and its two parts that need no browser: `watchAddress` and `movedOn` |
| `test_support.ts` | For the tests only: `linkProblems` (what a rendered page's links may be) and `at` (a page rendered at a given address) |
| `fragment.test.ts` | Walks every builder and refuses an identifier in a path or query; scans the app's source for anything that writes or reads before `#`; holds that a link with its identifiers in the query names nothing |

The builders: `postingHref`, `logInFor` and `safeBack` (`jobs/paths.ts`), `listingHref` and
`profileHref` (`directory/paths.ts`), `editHref` and `closeHref` (`post/paths.ts`), `requestHref`
(`requests/copy.ts`), `threadHref` (`messages/copy.ts`).

The pages: one posting, one listing, a profile, editing and closing a posting, a conversation, a
request, and the log-in page's way back (`app/AppShell.tsx`). Each calls `useAddress` inside a
Suspense boundary (it calls the router's `useSearchParams`, which a static export renders in
the browser only) and keys its body by the identifier, so another item named in the fragment
starts the body afresh.

No page reads an identifier from the query. A link with its identifiers after `?` names nothing: the page says the
link does not name an item (for a conversation, that it is not in this account) and reads nothing
from the network. The app was not hosted before this rule, so no link in that form was given out.

`useAddress` reads `window.location` and follows three kinds of change without a reload: an edit
of the address bar (`hashchange`), Back and Forward (`popstate`), and the router's own navigation
to the same page with another fragment, which changes the address after rendering: the router
hands out a new `useSearchParams()` object on every change of address, and `useAddress` reads
the address again once that render is done.

## What checks it

- `fragment.test.ts`, in CI: the builders, the source scan, the parsers, and the two parts
  of `useAddress` that need no browser.
- Each page's own test, in CI: the page rendered at a fragment address opens the item; rendered at
  the same identifiers in the query it says the link names nothing; and no link in any rendered
  page carries a query or goes to a path the app has no page for (`test_support.ts`).
- `scripts/check_fragment.mjs`, not in CI yet: `useAddress` itself, in a headless browser against
  the built site. The app's tests have no browser, so until that script runs in CI, that it
  follows `hashchange`, `popstate` and the router is checked only when someone runs it.
