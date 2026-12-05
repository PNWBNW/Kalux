// The words of the screen an account gets when it opened but this app cannot use what is stored in
// it (account/problem.ts), and of the saved-account file written by a newer version. Each says
// what happened, whether anything is lost, and the way on.
//
// Rules (account_problem.test.tsx holds them): nothing promised that the code does not do; no em
// dash; no word from fishing. The product's name comes from @kalux/core.

import { PRODUCT_NAME } from "@kalux/core";

export const ACCOUNT_PROBLEM = {
  newer_version: {
    heading: "This account was saved by a newer version",
    text: `Your account opened, but it was last saved by a newer version of ${PRODUCT_NAME} than this page, and this page cannot read it.`,
    safe: "Nothing is lost. This page has changed nothing in your account and will not change anything while it cannot read it.",
    // An account lives in this browser, for this site alone, so the newer version that saved it
    // ran here: there is no other place to send the person.
    next: `A newer version of ${PRODUCT_NAME} saved this account in this browser, on this site. Reload this page to get that version. If this page still cannot read it, this site has gone back to an older version for now: log out and try again later. Your account stays as it is until then.`,
  },
  damaged: {
    heading: "Part of this account could not be read",
    text: "Your account opened, but what is stored for it is damaged.",
    safe: "This page has changed nothing in it.",
    next: "A saved-account file is the way back: log out, then open the account from the file on the login page.",
  },
  wrong_kind: {
    heading: "This account holds the other kind of profile",
    text: "Your account opened, but the profile stored in it is for the other kind of account, so this page cannot use it.",
    safe: "This page has changed nothing in it.",
    next: "A saved-account file is the way back: log out, then open the account from the file on the login page.",
  },
  storage: {
    heading: "This browser's storage refused",
    text: "Your account opened, but this browser would not read or write what is stored for it. It can do this in a private window, or when the device is out of space.",
    next: "Reload this page to try again. If it happens again, log out and try in an ordinary browser window.",
  },
  /**
   * Met on the login page, before anything opened. Shown only after the passphrase opened the
   * account's key slot (packages/vault, accounts.ts), so "right" below is what the vault checked.
   */
  atLogin: {
    newer_version: {
      heading: "This account was saved by a newer version",
      text: `Your username and passphrase are right, but this account was last saved by a newer version of ${PRODUCT_NAME} than this page, and this page cannot open it.`,
      safe: "Nothing is lost. This page has changed nothing in your account and will not change anything in it.",
      next: `A newer version of ${PRODUCT_NAME} saved this account in this browser, on this site. Reload this page to get that version, then log in again. If this page still cannot open it, this site has gone back to an older version for now: try again later. Your account stays as it is until then.`,
    },
  },
  actions: {
    reload: "Reload this page",
    log_out: "Log out",
    loggingOut: "Logging out",
    back: "Back to log in",
  },
  /** On the login page, beside the accounts that did open: the ones a newer version saved, by kind ("customer"). */
  newerBeside: (kinds: string) =>
    `Your ${kinds} account under this username was saved by a newer version of ${PRODUCT_NAME}, so this page cannot open it. Nothing in it is lost. Reload this page to get that version.`,
  /** A saved-account file opened over an account a newer version saved on this device. */
  newerOnDevice: `This device holds this account as saved by a newer version of ${PRODUCT_NAME}. The file was not opened, and nothing on this device was changed or replaced. Reload this page to get that version, then log in with your passphrase.`,
  /** For a saved-account file written by a newer version, in place of the login page's own line. */
  fileNewer: `This file was saved by a newer version of ${PRODUCT_NAME}, so this page cannot open it. Nothing was changed: the file and this device are as they were. Open the file with the newer version of ${PRODUCT_NAME}.`,
} as const;
