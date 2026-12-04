// How a write's network fee is paid. The app never names an amount: Shield works out the fee and
// shows it in its own prompt.
//
// - "public": paid from the account's public credits. The fee is public, so it names the account
//   that paid it, and anyone can see which account sent the transaction and when.
// - "private": paid from a private credits record. The fee does not name the account. Shield must
//   hold private credits for it, and Shield's prover may fail to build a private fee (seen in
//   another app on Shield's phone app, 2026-10-27); the write then fails and nothing falls back
//   to a public fee on its own.
//
// Shield may also pay the fee itself (its prompt then says so). The fee then names Shield's
// paying account, not the person's, and the choice made here is not used. Which calls Shield pays
// for, and on which network, is Shield's decision and is not documented.

export const FEE_CHOICES = ["public", "private"] as const;

export type FeeChoice = (typeof FEE_CHOICES)[number];

export const isFeeChoice = (value: unknown): value is FeeChoice => (FEE_CHOICES as readonly unknown[]).includes(value);

/** What the adapter is told: whether the fee is private. */
export const privateFeeFor = (choice: FeeChoice): boolean => choice === "private";
