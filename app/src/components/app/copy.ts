// Every word of the signed-in app and its setup: the doors, the account, the recovery key, Shield,
// the name, logging in, the person's side and the account page.
//
// Rules (app.test.tsx holds them): nothing claims a protection that is not built (rule K-04);
// what is stored and where is said exactly as the vault does it; anything that waits on the
// programs says so; no em dash; no word from fishing. The product's name comes from @kalux/core.

import { MIN_NAME_LENGTH, MAX_NAME_LENGTH, PRODUCT_NAME } from "@kalux/core";
import { MAX_USERNAME_LENGTH, MIN_NEW_PASSPHRASE, MIN_USERNAME_LENGTH, type Role } from "@kalux/vault";
import { BLOCKS_PER_DAY, RELEASE_HOLD_BLOCKS } from "@kalux/chain";
import { DAY_WORDS, realDays } from "../when/days_copy";

/** The program days a released name is held for the account that gave it up (365 of 28,800 blocks). */
const HOLD_DAYS = RELEASE_HOLD_BLOCKS / BLOCKS_PER_DAY;

export const APP = {
  title: (page: string) => `${page} | ${PRODUCT_NAME}`,
  nav: "Your account",
  menu: "Menu",
  home: `${PRODUCT_NAME}, your side`,
  front: `${PRODUCT_NAME}, front page`,
  skip: "Skip to the content",
  toDark: "Switch to the dark theme",
  toLight: "Switch to the light theme",
  beingBuilt: "Being built",
  logOut: "Log out",
  loggingOut: "Logging out",
  opening: "Opening your account on this device",
  needsScript: `This part of ${PRODUCT_NAME} runs in your browser and needs JavaScript turned on.`,
  links: { side: "Discover", account: "Profile" },
  footer: `${PRODUCT_NAME} is being built. Nothing is live on the Aleo network yet.`,
} as const;

/** The three doors, from docs/product/PRODUCT.md: who you are, and what that side of the app is for. */
export const DOORS: Readonly<Record<Role, { title: string; line: string; short: string }>> = {
  worker: { title: "Looking for work", line: "For finding jobs posted by businesses, and applying to them.", short: "worker" },
  business: {
    title: "I run a business",
    line: "For posting jobs, answering requests from customers, and seeing who applies.",
    short: "business",
  },
  customer: { title: "I need work done", line: "For finding businesses by the kind of work they do, and asking for work to be done.", short: "customer" },
};

export const STEPS = {
  label: "Setup",
  names: { door: "Who you are", account: "Your account", recovery: "Recovery key", wallet: "Shield", name: "Your name" },
  current: "current step",
  done: "done",
} as const;

export const DOOR_STEP = {
  heading: "Which of these are you?",
  text: "Your answer decides which side of the app you land on. You can make a worker and a customer account under one username; a business needs a username of its own.",
  doorsLabel: "Pick one",
  haveAccount: "Already have an account on this device?",
  logIn: "Log in",
} as const;

export const ACCOUNT_STEP = {
  heading: "Create your account",
  text: `Your account is kept on this device, encrypted with your passphrase. ${PRODUCT_NAME} has no server: your username and passphrase are never sent anywhere.`,
  as: (door: string) => `Account for: ${door}`,
  change: "Pick another",
  username: "Username",
  usernameHint: `${MIN_USERNAME_LENGTH} to ${MAX_USERNAME_LENGTH} letters, digits, dots, dashes or underscores. An email address works too. Nobody else sees it.`,
  passphrase: "Passphrase",
  passphraseHint: `At least ${MIN_NEW_PASSPHRASE} characters, with a letter and a space or a symbol. A few plain words with spaces between them work well.`,
  strength: (s: string) => `Strength: ${s}`,
  suggest: "Suggest a passphrase",
  show: "Show passphrase",
  repeat: "Type the passphrase again",
  create: "Create account",
  creating: "Creating your account. This takes a moment on purpose: it makes your passphrase slow to guess.",
} as const;

export const STAY = {
  label: "Keep me logged in here for 24 hours",
  hint: "Off unless you tick it. While it is on, anyone who can use this device, or copy this browser's files, can open your account until the 24 hours end. Log out to end it sooner.",
} as const;

export const ACCOUNT_ERRORS = {
  username: `Use ${MIN_USERNAME_LENGTH} to ${MAX_USERNAME_LENGTH} letters, digits, dots, dashes or underscores, or an email address.`,
  usernameEmpty: "Type a username.",
  passphraseEmpty: "Type a passphrase.",
  mismatch: "The two passphrases are not the same.",
  exists: "This device already has that kind of account under this username. Log in instead.",
  personUsername: "This username holds a person's account on this device. A business needs a username of its own.",
  businessUsername: "This username holds a business on this device. A worker or customer account needs a different username.",
  unreadable: "Something is stored on this device for this username that this version cannot read. Pick another username.",
  deviceOnly: "This is checked on this device only.",
  unexpected: "The account could not be made on this device. The browser may be refusing storage, as it can in a private window.",
} as const;

export const RECOVERY_STEP = {
  heading: "A recovery key",
  text: "If you forget your passphrase, a recovery key is the only way back into this account. Nobody else can reset it: there is no server and no company account behind it.",
  make: "Make a recovery key",
  making: "Making your recovery key",
  passphrase: "Your passphrase",
  passphraseHint: "Needed to make the key. It stays on this device.",
  wrongPassphrase: "That passphrase does not open this account.",
  codeLabel: "Your recovery key",
  codeText: "Write it down, or keep it somewhere safe away from this device. It is shown once and is not stored anywhere. Anyone who has it, your username, and this device or a saved copy of the account can open it.",
  saved: "I have saved my recovery key",
  savedError: "Tick this once you have saved the key.",
  continue: "Continue",
  skip: "Skip for now",
  skipWarning: "Without a recovery key, a forgotten passphrase cannot be replaced by anyone, and the account and everything in it are lost.",
  skipConfirm: "I understand. I can make one later from my profile.",
  skipConfirmError: "Tick this to skip the recovery key.",
  skipDo: "Skip the recovery key",
  back: "Make one after all",
  existing: "This account already has a recovery key, made earlier. Making a new one stops the old one working.",
  keep: "Keep the key I already have",
} as const;

export const WALLET_STEP = {
  heading: "Link Shield",
  text: "Messages and applications will travel as private records on the Aleo network, and names are registered there. Shield is the wallet that signs them: your keys stay in Shield, and Shield asks you before anything is signed.",
  oneKind: "One Shield account holds one kind of account: a business's, or a person's. A person's worker and customer accounts may share one.",
  states: {
    looking: "Looking for Shield in this browser.",
    missing: "Shield is not in this browser. Install it, then reload this page.",
    getShield: "Get Shield",
    ready: "Shield is here and not connected yet.",
    connect: "Connect Shield",
    connecting: "Waiting for Shield. Approve the connection in the Shield window.",
    connected: (address: string) => `Connected to ${address}.`,
    refused: "You declined the connection in Shield. Connect again when you are ready.",
    failed: (message: string) => `Shield could not connect: ${message}`,
    tryAgain: "Try again",
    wrongNetwork: (found: string, expected: string) => `Shield is set to ${found}. Switch Shield to ${expected}, then connect again.`,
    disconnected: "Shield ended the connection. Connect again.",
    accountChanged: "You picked another account in Shield. Connect again to link the one you want.",
  },
  link: "Link this Shield account",
  linking: "Checking this Shield account",
  linked: (address: string) => `Linked: ${address}`,
  kind: {
    other: (kind: string) => `This Shield account already belongs to a ${kind}'s account. Use another Shield account for this one.`,
    notOpen: "The names program is not live yet, so the kind of this Shield account cannot be checked now. It is checked again before a name is registered.",
    unreadable: "The Aleo explorer could not be read just now. Try again in a moment.",
  },
  later: "Shield will be needed once the programs are live. Until then nothing can be signed, so you can link it later. Your account stays unfinished until you do.",
  laterDo: "Continue without Shield for now",
  next: "Continue",
} as const;

export const NAME_STEP = {
  heading: "Your name",
  text: `Your name is how people find you on ${PRODUCT_NAME}.`,
  public: "Public",
  publicText:
    "A registered name is public, with your Aleo account beside it, the kind of account, a business's field of work and when it was registered. The kind of account stays on record for that Shield account even if the name is given up.",
  field: "Your field of work",
  fieldHint: "Customers will find businesses by the kind of work they do. It is public once your name is registered.",
  fieldPick: "Pick a field of work",
  fieldError: "Pick the field of work your business is in.",
  name: "Name",
  nameHint: `${MIN_NAME_LENGTH} to ${MAX_NAME_LENGTH} characters: the letters a to z, the digits 0 to 9 and hyphens.`,
  reserved: (name: string) => `${name} is reserved and cannot be registered.`,
  tooClose: (name: string, word: string) => `${name} reads too close to ${word}, which is reserved.`,
  business: (name: string) => `${name} is kept for the business it names, so only the account the admin keeps it for can register it here.`,
  businessClose: (name: string, word: string) => `${name} reads too close to ${word}, a name kept for the business it names. Pick a name that is plainly your own.`,
  lookAlike: (like: string) => `This looks like ${like}, a name you already know. Check that it is the one you mean.`,
  fits: (name: string) => `${name} follows the rule.`,
  closed: "Names open when the programs are live. Until then no name can be registered, and your account stays unfinished.",
  closedTag: "Not open yet",
  finishLater: "Finish setup for now",
  needWallet: "Link Shield first: the name is registered to your Shield account.",
  check: "Check if it is free",
  checking: "Asking the Aleo explorer",
  explorerNote: "Checking a name asks the public Aleo explorer about it, so the explorer's operator sees the name you check.",
  available: {
    free: (name: string) => `${name} is free.`,
    yours: (name: string) => `${name} is already yours.`,
    taken: (name: string) => `${name} is taken.`,
    reserved: (name: string) => `${name} is reserved.`,
    held: (name: string) => `${name} was given up less than ${DAY_WORDS.blockDays(HOLD_DAYS)} ago, about ${realDays(HOLD_DAYS)} days at today's pace, and only the account that gave it up may take it back until then.`,
    unreadable: "The Aleo explorer could not be read just now. Try again in a moment.",
  },
  register: (name: string) => `Register ${name}`,
  registering: "Approve the request in Shield. Waiting for the network to take it.",
  outcome: {
    notOpen: "Names are not open yet: nothing was sent.",
    kind: "This Shield account belongs to the other kind of account, so the names program would refuse it. Link another Shield account.",
    wallet: "Shield is not connected on the right network. Connect it again on the Shield step.",
    declined: "You declined in Shield. Nothing was sent.",
    failed: "The name was not registered. Nothing on your account changed.",
    unknown: "Shield sent the request and the network has not answered yet. It may still go through; check again later.",
    unconfirmed: "The network took the request, but does not show the name as yours. It was not saved as your name.",
    registered: (name: string) => `${name} is registered to your Shield account.`,
  },
} as const;

export const LOGIN = {
  heading: "Log in",
  text: "Accounts live on the device they were made on. To use one on this device for the first time, open it from a saved-account file.",
  tabsLabel: "How to open your account",
  tabs: { passphrase: "Passphrase", recovery: "Recovery key", file: "Saved-account file" },
  username: "Username",
  passphrase: "Passphrase",
  logIn: "Log in",
  opening: "Opening your account",
  noMatch: "That username and passphrase do not open an account on this device.",
  unexpected: "The account could not be opened on this device. The browser may be refusing storage, as it can in a private window.",
  stillRemembered:
    "You are logged out, but this device may still keep your account open until 24 hours after you logged in. Log in and log out again to try once more. Clearing this site's data in the browser also ends it, but it deletes the account from this device too, so save a copy first.",
  damaged: "The account opened, but what is stored for it is damaged. A saved-account file is the way back.",
  which: "This username holds more than one account here. Which one do you want to open?",
  door: "Which account",
  newHere: "New here?",
  create: "Create an account",
  recovery: {
    text: "Use the recovery key you saved when you made the account, and choose a new passphrase.",
    code: "Recovery key",
    codeHint: "28 characters in seven groups of four. Dashes and spaces do not matter.",
    codeShape: "That does not look like a recovery key. Check each group of four.",
    newPassphrase: "New passphrase",
    repeat: "Type the new passphrase again",
    submit: "Set the new passphrase and log in",
    noMatch: "That recovery key does not open an account of that kind under that username on this device.",
    damaged: "The recovery key opened its copy of the account key, but the account's data does not open with it. Nothing was changed.",
  },
  file: {
    text: "A saved-account file holds your account exactly as stored, still encrypted. Opening it puts the account on this device.",
    file: "Saved-account file",
    fileHint: "A file ending in .kalux, saved from the profile page.",
    fileMissing: "Choose the file to open.",
    secret: "Open it with",
    withPassphrase: "My passphrase",
    withCode: "My recovery key",
    submit: "Open this account",
    replace: "This device already holds this account. Opening the file replaces what is here, and anything written here since the file was saved is lost.",
    replaceConfirm: "Replace what this device holds",
    older: "The account on this device has been changed as many times as the copy in the file, or more. The file may be older.",
    olderConfirm: "Open the file anyway",
    errors: {
      NOT_A_KALUX_FILE: `This is not a saved ${PRODUCT_NAME} account, or it was changed after it was saved.`,
      NEWER_VERSION: `This file was saved by a newer version of ${PRODUCT_NAME}.`,
      WRONG_ACCOUNT: "This file holds another account. Check the username and which account it is.",
      NO_MATCH: "That passphrase or recovery key does not open this file.",
      DAMAGED: "The file opened, but its contents are damaged or incomplete.",
      ROLE_CONFLICT: "This username holds the other kind of account on this device, so this one cannot be opened here.",
    },
    unreadableFile: "The file could not be read.",
  },
} as const;

export const SIDE = {
  unfinished: {
    title: "Your account is not finished",
    noWallet: "It has no linked Shield account and no name yet.",
    noName: "It has no name yet.",
    why: "Names open when the programs are live.",
    back: "Back to setup",
  },
  worker: {
    heading: "Jobs",
    text: "Jobs posted by businesses will be listed on the job board, and you will apply from there.",
    empty: "The job board opens when the programs are live.",
    emptyNext: "Until then there are no jobs to show.",
  },
  business: {
    heading: "Your business",
    field: (field: string) => `Field of work: ${field}`,
    post: { heading: "Post a job", empty: "Posting a job opens when the programs are live.", next: "Your jobs will be listed under Your postings, with how long each stays open." },
    requests: {
      heading: "Requests",
      empty: (field: string) => `Requests from customers in ${field} will be listed under Requests in your field once the programs are live.`,
      next: "You will be able to answer one, or pass on it.",
    },
    applicants: { heading: "Applicants", empty: "People who apply to your jobs will be listed under Your postings, on each posting's Applications received.", next: "There is nobody to show until you have posted a job." },
  },
  customer: {
    heading: "Businesses",
    text: "Find a business by the kind of work it does.",
    filter: "Kind of work",
    any: "Any kind of work",
    empty: "No businesses to show yet. The directory opens when the programs are live.",
    emptyIn: (field: string) => `No businesses in ${field} to show yet. The directory opens when the programs are live.`,
  },
} as const;

export const PROFILE = {
  heading: "Your account",
  rows: { username: "Username", door: "Account for", name: "Name", wallet: "Shield account", field: "Field of work" },
  noName: "No name yet",
  noWallet: "Not linked",
  noField: "Not picked yet",
  private: "Only you",
  stored: {
    heading: "Where your account is kept",
    text: "On this device only, in this browser's storage, encrypted with a key that only your passphrase (or your recovery key) opens. None of it is sent anywhere. Clearing this browser's data for the site deletes it, and a saved-account file is the only copy anywhere else.",
    /** The same, once names are open: what then leaves this device. */
    textOpen:
      "On this device only, in this browser's storage, encrypted with a key that only your passphrase (or your recovery key) opens. None of it is sent anywhere, except what you register on the Aleo network, which is public there: your name, the kind of account and a business's field of work. Linking Shield also asks the Aleo explorer about that Shield account. Clearing this browser's data for the site deletes the account, and a saved-account file is the only copy anywhere else.",
    save: "Save a copy of this account",
    saveHint: "Downloads a .kalux file, still encrypted. Keep it off this device; it opens with your passphrase or your recovery key. The file's name does not say whose account it is: you need your username to open it.",
    saved: "Your browser was handed the file to save.",
    saving: "Preparing the file",
    failed: "The file could not be made. The stored account may be damaged.",
  },
  recovery: {
    heading: "Recovery key",
    has: "This account has a recovery key.",
    none: "This account has no recovery key. A forgotten passphrase would lose it for good.",
    make: "Make a new recovery key",
    replaceNote: "A new key replaces the old one, which stops working.",
    passphrase: "Your passphrase",
    passphraseHint: "Needed to make a new key.",
    noMatch: "That passphrase does not open this account.",
    making: "Making the key",
    made: "Your new recovery key. Write it down or store it somewhere off this device now: it is shown only this once.",
    done: "I have saved it",
  },
  stay: {
    heading: "Staying logged in",
    on: (until: string) => `On, until ${until}. Log out to end it sooner.`,
    off: "Off. You will log in again each time this page opens.",
  },
} as const;

export const SAMPLE = "Sample";
