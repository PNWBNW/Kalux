# Posting a job

A business posts, edits and closes a job on the board (`kalux_jobs_v1`). The pages are in
`components/post`, their words in `components/post/copy.ts`; the routes are `app/(app)/jobs/new`,
`jobs/edit` and `jobs/close`. "Your postings" (`components/jobs/YourPostingsPage.tsx`) carries
the actions on each of the business's own postings.

| File | What |
|---|---|
| `service.ts` | `postJob`, `editJob`, `closeJob`; sending again (`deliver`), giving up (`discard`), clearing a given-up post (`clearGivenUp`, decided by `postFate`), finishing sends left open (`settle`); what the account may do now (`readStanding`, `postBlocked`, `nameStanding`); the body's size (`measureBody`) |
| `sending.ts` | The vault's `posting_sends` collection: one entry per change on its way, its stage and why it failed |
| `jobs_port.ts` | The one door to the chain: a jobs call made into the wallet's write request, with a public fee |
| `form.ts` | The form's fields as typed, checked into a posting core accepts, and a posting turned back into the form for an edit. Pay is shown in US dollars only for now (core's `CURRENCIES_OFFERED`); the currency is sent only with shown pay |
| `test_support.ts` | A scripted chain and a fake Shield that runs the program's checks, for the tests |
| `post.test.ts` | Post, edit and close over a real vault in memory: the key before the send, refusals that send nothing, failed and uncertain sends, lock and reopen |
| `ends.test.tsx` | A removed posting's applications, received and on its page; clearing a given-up post, refused while it may land; two tabs on one vault |
| `../locks/hold.ts` | The lock each send holds across tabs: Web Locks, or a lease in the vault (`hold.test.ts`) |

## The hiring key

Made on the device for each new posting: a P-256 pair and a 64-byte ML-KEM-768 seed (algorithm 1,
through crypto's hybrid code). The public halves go on chain, in `hiring_key` and `hiring_kem`, and
in the body. The private halves are kept in the vault's `keys` collection (`hiring` and
`kemHiring`, by posting id).

They are written in one vault transaction with the posting's line in `postings` and its send entry
in `posting_sends`, before Shield is asked. So an application sealed to the key can be opened even
if the page goes away while Shield is asking, and a send that lands is never left without its key.

## When a send fails

Nothing is on chain and nothing shows on the board. The entry stays, with its id, its key and why
it failed, and the pages list it with Try again and Give up.

- **Try again** sends the same posting under the same id and key, after reading the chain again
  (the fee setting, the name, the cap). Only one send per posting runs at a time; see "Two tabs"
  below.
- **When Shield did not say** how a try ended (it timed out, the page stopped waiting, or the page
  went away while Shield asked), the entry keeps that try, with when Shield was asked and the
  transaction id when Shield gave one. Try again first looks for the change on chain: a post's
  posting; an edit only once the posting's `updated_at` has moved past the height the edit was
  kept against, and its words, facts, pay (with its currency) and days read as the edit (a renewal keeps the words, so
  words alone cannot tell); a close's posting no longer open. If it is there, the entry is
  finished and nothing is sent. If not, and the transaction id is known, the explorer is asked:
  accepted finishes it, rejected lets Try again send at once. Otherwise Try again signs nothing
  (`still_pending`) until 15 minutes after Shield was asked (`RESEND_WAIT_MS`, this app's choice).
  After that it can send again; if the first copy still lands, a post's second copy is rejected
  (the id is used) and an edit's lands too, and either way a second fee is paid.
- **A post given up in another tab** while this tab's try was with Shield stays given up when the
  try ends (its transaction id is kept): it is never sent again. If the try landed, it is finished.
- **If the vault cannot record** how a try ended (it was locked by Log out while Shield asked),
  the outcome is still shown, and the entry stays "asking" until a page reads the chain for it.
- **Give up** deletes the seeds, the posting's line and the entry, in one transaction. When the
  send may have landed (Shield did not say, or the page went away while it asked), the chain is
  read first: a send that landed is finished; a post shown never to have landed (below) is taken
  away whole; any other post becomes **given up**: its seeds, line and entry stay, it still counts
  toward the cap, and it is never sent again. Giving up an edit or a close leaves the posting as
  the chain has it.
- On opening, the pages finish any entry whose change is now on chain (`settle`).

## Never landed, and clearing a given-up post

A post's transaction pays a public fee and spends no record, and an Aleo transaction has no expiry
of its own, so without more a post that Shield may have sent could land at any later time. So
every post names the last block it may land in: `valid_until`, an input of `kalux_jobs_v1`'s
`post`, whose finalize refuses the post in any later block. The app sets it to the height it reads
just before marking the entry "asking", plus `POST_WINDOW_BLOCKS` (1,200, about an hour at 3
seconds a block), and keeps the largest one of every try in the entry as `landBy`, written before
Shield is asked.

`postFate` decides, reading the chain fresh: first the latest height, then the posting at that
height or later.

- The posting is there: **landed**. It is finished, and its seeds stay.
- No try was ever handed to Shield: **never**.
- No `landBy` was kept (an entry from before it was recorded): **unbounded**. Nothing can show it
  never landed, so it is never cleared.
- The height is more than `SETTLED_BLOCKS` (100) past `landBy`: **never**, but only after two
  more checks, since "never" lets the hiring key be deleted and it cannot be made again. Every
  transaction id Shield gave for a try (`txIds`, kept through later tries and through giving up)
  is looked up: one the explorer shows accepted means **landed**, whatever the posting read said,
  and one it cannot read refuses. Then the height and the posting are read a second time, and
  that reading must say "never" too. Every try's block limit has passed, so no try can land, and
  the margin covers an explorer a little behind the network. A post keeps at most 16 ids
  (`MAX_TX_IDS`); one tried that many times is not tried again (`too_many_tries`).
- Otherwise: **may still land**, from block `landBy + 101` on it can be decided.

**Check and clear** (`clearGivenUp`), on a given-up post in "Your postings": "never" deletes the
seeds, the line and the entry in one transaction, after checking the entry is the one it read;
"landed" finishes it and keeps everything; "may still land", "unbounded" or a chain it cannot read
are refused, and nothing is deleted. Try again on a post that may have landed, once it is "never",
sends at once under the same id and key, since the earlier tries cannot land. The seeds a landed
posting needs are never deleted: they go only when the chain, read after the height, shows the
posting absent and past its last block.

## A posting the administrator removed

The administrator's `remove` takes a posting off the board; the vault is not touched. Its page
shows anyone else only that it was removed, and shows the business that posted it (the account
signed in is the posting's poster) its title, what removal means, and the applications it
received, which open with the kept seeds (`components/post/RemovedPosting.tsx`). Applications still
sealed to it arrive and open as before.

## Two tabs

Two tabs of one account share its vault, and each can press Try again or Give up. Two guards stop
a change being sent twice:

- **A lock per entry** (`../locks/hold.ts`), held while a send or a give-up runs, named
  `kalux-post-<id>` (and `kalux-apply-…`, `kalux-letter-…`, `kalux-request-…`, `kalux-answer-…`
  for the other sends). It is the browser's Web Locks (`navigator.locks`, `ifAvailable`) where the
  browser has them, so a second tab is answered at once and signs nothing. Where it has none, it is
  a lease in the vault (`send_leases`): taking it is one vault transaction, and the vault's own
  transactions are one at a time across tabs by compare-and-write, so one tab wins. A lease lasts
  90 seconds and is renewed every 20 while its send runs; a tab that crashes holds it until it runs
  out, and the page says so.
- **The check in the transaction** that marks the entry "asking" (and in give-up and clear): the
  entry must be as this tab read it, or it is refused (`in_progress`). It stops a tab that read
  the entry before another tab marked it. It does not stop a tab that reads the entry after it
  was marked "asking", for instance once a lease has lapsed while the first tab still waits on
  Shield: such an entry reads as left behind by a page that went away. For a post that case is
  still refused, since a post's last try waits `RESEND_WAIT_MS` (`still_pending`) unless the chain
  shows how it ended. For applications, messages and requests it is not: a lapsed lease can let a
  second tab ask Shield again for the same one.

## Editing and closing

An edit sends the same hiring key again, rebuilt from the kept public key and seed. The program
would take a new key, but this app never sends one, so every application to the posting opens
with the same seeds. The program refuses an edit to a posting that is closed or past its end, or
when the poster no longer holds the business name; the app reads those first and sends nothing. A
device without the key cannot edit.

A close is public and permanent. It works on an open posting, past its end or not, and needs no
key. The key and the posting's line stay in the vault, so applications that arrived before the
close, and any sent after it, can still be opened.

## Until the programs are deployed

The wallet's write path refuses any program not in its pinned table, so on the real build the
pages show what would be sent and send nothing. The tests reach the program's checks through
`test_support.ts`, never through Shield.

## The sample

`components/post/sample.tsx` is a fixture for screenshots, marked `SAMPLE-FIXTURE-POST`: a sample
business, its postings from the jobs pages' sample board, and changes on their way. It takes the
board as an input (`SampleBoard`), so no file the app ships imports the board. No route imports
the fixture, and a test checks that the built site holds none of it. A screenshot run adds pages
of its own that hand it the board, builds, takes the pictures, and deletes those pages. Every page it fills
carries the Sample label, and none of its buttons sends anything.
