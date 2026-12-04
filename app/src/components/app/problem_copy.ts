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
    next: `Open it with the newer version of ${PRODUCT_NAME}. Reloading this page fetches the version this site serves now, which may be the newer one. If it is not, log out and open the account where you used the newer version.`,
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
  actions: {
    reload: "Reload this page",
    log_out: "Log out",
    loggingOut: "Logging out",
  },
  /** For a saved-account file written by a newer version, in place of the login page's own line. */
  fileNewer: `This file was saved by a newer version of ${PRODUCT_NAME}, so this page cannot open it. Nothing was changed: the file and this device are as they were. Open the file with the newer version of ${PRODUCT_NAME}.`,
} as const;
