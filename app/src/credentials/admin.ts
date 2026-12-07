// This app's admin account: the address every Kalux program's @admin annotation names (Joshua's,
// given 2026-12-04; a public address, never a key). The reader's check says so when a credential's
// issuer is this account (work-history.md, section 4.4). Chain has no constant for it yet, so it is
// here; `admin.test.ts` reads programs/run_tests.py, which checks every annotation against the same
// address, so the two cannot drift apart unseen.

export const ADMIN_ACCOUNT = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z";
