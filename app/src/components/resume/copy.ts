// Every word of the resume pages: "Your resume", "Show facts" and "Check facts" (the reader's
// page). Plain and direct, no dashes for pauses, nothing from fishing.
//
// What a disclosure proves is said exactly (rule K-04): that each fact shown belongs to the
// resume the worker committed to, under one root. Never that a fact is true, who wrote it, who
// sent it, or when. Facts a business vouches for are later work. The root stays the same for
// every reader until the resume changes, and the pages say so.

import { MAX_RESUME_FACTS, MAX_RESUME_TEXT_BYTES, PRODUCT_NAME, RESUME_PLACES, type DisclosureRefusal, type ResumeFactKind, type ResumeGroup } from "@kalux/core";
import type { EditRefusal, ShowRefusal } from "../../resume/service";

const n = (x: number) => x.toLocaleString("en-US");
const facts = (count: number) => (count === 1 ? "1 fact" : `${n(count)} facts`);

export const RESUME = {
  title: (page: string) => `${page} | ${PRODUCT_NAME}`,
  sample: "Sample",
  beingBuilt: "Being built",
  sampleNote: "A sample resume, made up to show how these pages look. It is not anyone's, and nothing here was kept or sent.",
  kept: "Kept only in your account",
  loading: "Reading your resume",
  damaged: "Your resume in this account could not be read, so this page changes nothing in it. It may have been written by a newer version of this app.",
  notWorker: {
    title: "Resumes are for people looking for work",
    text: "This account is not a worker's account, so it keeps no resume. You can still check facts someone showed you.",
  },

  nav: { mine: "Your resume", show: "Show facts", check: "Check facts", label: "Resume" },
  side: { worker: "Your resume", business: "Check resume facts someone showed you" },

  mine: {
    heading: "Your resume",
    text: "Facts about your work, kept sealed in your account's vault on this device. Nothing here goes to the network. You choose which facts to show, and to whom, on Show facts.",
    count: (count: number) => `${facts(count)} of ${n(MAX_RESUME_FACTS)}`,
    bytes: (used: number) => `${n(used)} of ${n(MAX_RESUME_TEXT_BYTES)} bytes of text`,
    empty: { title: "Your resume has no facts yet.", line: "Add the jobs you held, your skills, licences and courses. Each one is a fact you can later show or keep." },
    edit: "Edit",
    editLabel: (what: string) => `Edit: ${what}`,
    remove: "Remove",
    removeLabel: (what: string) => `Remove: ${what}`,
    confirmRemove: "Remove this fact?",
    confirmYes: "Yes, remove it",
    confirmNo: "Keep it",
    added: "Added to your resume.",
    saved: "Saved.",
    removed: "Removed from your resume.",
    show: "Show facts",
  },

  form: {
    addHeading: "Add a fact",
    editHeading: "Edit this fact",
    kind: "Kind of fact",
    kindHint: "Each fact is shown or kept on its own.",
    optional: "Optional",
    add: "Add to resume",
    save: "Save changes",
    cancel: "Cancel",
    choose: "Choose one",
    month: "As year and month, like 2024-03.",
    year: "As a year, like 2019.",
    full: `Your resume holds ${n(MAX_RESUME_FACTS)} facts, the most it can. Remove one to add another.`,
  },

  root: {
    heading: "Your resume's root",
    text: "When you show facts, they come with a root: one value that stands for your whole resume, worked out from every fact and a secret only this account holds. A reader checks each fact against it.",
    none: "Your resume has no root yet. It gets one the first time you show facts.",
    label: "Root",
    same: "Every reader you show facts to gets this same root until you change your resume. So two readers who compare roots can tell they were shown parts of the same resume, even if they were shown different facts. That also lets one reader see that two things you sent come from one resume.",
    changes: "Any change to your resume gives it a new root. Facts you showed before still check against the old root.",
    renew: "Make a new root",
    renewHint: "Facts you show after this cannot be matched to facts you showed before, by the root. Readers who already hold facts keep them.",
    renewed: "Your resume has a new root.",
  },

  show: {
    heading: "Show facts",
    text: "Pick the facts to show. Below is exactly what the reader will see, and what stays hidden.",
    legend: "Facts to show",
    group: (label: string, count: number) => `${label} (${n(count)})`,
    all: "Pick all",
    none: "Pick none",
    nothing: "Pick at least one fact. Facts shown with none chosen would prove nothing.",
    noFacts: { title: "There is nothing to show yet.", line: "Add facts to your resume first." },
    addFacts: "Go to your resume",
    preparing: "Making your resume's root",
    prepareFailed: "Your resume's root could not be made",
    tryAgain: "Try again",
    readerCount: (count: number) => (count === 0 ? "The reader will see no facts yet." : `The reader will see ${facts(count)}.`),
    readerHeading: "What the reader will see",
    hiddenHeading: "What stays hidden",
    hiddenMine: (count: number) => (count === 0 ? "Nothing: every fact is shown." : `${facts(count)} of yours, listed here for you only.`),
    learns: "What else the reader learns",
    learnsItems: [
      "The root, which is the same for every reader until you change your resume.",
      `The place of each fact shown among ${n(RESUME_PLACES)} places. The places are drawn at random, so they say nothing about your other facts.`,
      "Not how many other facts your resume holds, and nothing about what they say.",
    ],
    giveHeading: "Give these facts to the reader",
    give: "Copy them, or save them as a file, and give them to the reader yourself. They carry no name. Anyone you give them to can pass them on.",
    copy: "Copy the facts",
    copied: "Copied. Paste them wherever you are talking with the reader.",
    copyFailed: "This browser did not allow copying. Select the text below and copy it yourself.",
    save: "Save as a file",
    fileName: "resume-facts.json",
    textLabel: "The facts as text",
    size: (chars: number) => `${n(chars)} characters`,
    applyNote: "To attach facts to a job application, open the posting and choose Apply: you pick the facts there, under the same root as here. They travel inside the sealed application, which this app sends once the letters program is live on the Aleo network.",
    applyTag: "Applying is not live yet",
    repeated: "Two of the facts you picked are the same fact. Pick one of them.",
  },

  check: {
    heading: "Check facts",
    text: "Someone gave you facts from their resume. Paste them here, or open the file. This page checks them in your browser; nothing is sent anywhere and nothing is kept.",
    pasteLabel: "The facts you were given",
    pasteHint: "The text starts with {\"format\":\"kalux-resume-facts\".",
    file: "Or open a file",
    check: "Check these facts",
    clear: "Clear",
    nothing: "Paste the facts, or open a file, first.",
    fileTooBig: "That file is larger than any set of resume facts.",
    fileUnreadable: "That file could not be read as text.",
    rootLabel: "Root you were given before",
    rootHint: "Optional. Paste the whole root from facts this person showed you before. These facts are then refused unless they come with exactly that root.",
    rootBad: "A root is 64 characters, each 0 to 9 or a to f. Paste all of it.",
  },

  reader: {
    okTitle: "Every fact below belongs to the resume behind this root.",
    okText: "Each one was checked against the root. None was changed after the root was made.",
    root: "Root",
    rootHint: "Compare all 64 characters with a root you were given before: the same full root means the same resume. Two roots that start alike can still be different roots.",
    matched: "This is the root you entered as the one you were given before.",
    shownHeading: (count: number) => `Shown: ${facts(count)}`,
    hiddenHeading: "Hidden",
    hidden: `The rest of the resume stays hidden. This page cannot tell how many more facts it holds: every resume is committed as ${n(RESUME_PLACES)} places, and a place not shown may hold a fact or nothing.`,
    placesNotShown: (count: number) => `${n(count)} of ${n(RESUME_PLACES)} places not shown.`,
    limitsHeading: "What this does not prove",
    limits: [
      "That any fact is true. Whoever made the resume wrote its facts. Facts a business vouches for are later work, not built yet.",
      "Who the resume belongs to, or who gave you these facts. They carry no name, and anyone can pass them on.",
      "When the root was made. It is not on the network and carries no date.",
    ],
    refusedTitle: "These facts were refused",
    refused: {
      malformed: "This is not a set of resume facts this app reads. It may be cut short, or changed.",
      too_long: "This is longer than any set of resume facts.",
      empty: "This shows no facts at all, so it proves nothing.",
      too_many: `This shows more facts than a resume holds (${n(MAX_RESUME_FACTS)}).`,
      repeated_place: "One place is shown twice.",
      repeated_fact: "The same fact is shown twice.",
      not_in_root: "At least one fact does not belong to the root. Something was changed after the facts were made: a fact, its salt, its place, its path or the root.",
      not_a_fact: "Something shown is not a resume fact this app reads.",
      other_root: "These facts come with another root than the one expected.",
    } satisfies Record<DisclosureRefusal, string>,
    refusedAll: "Nothing in it is shown, because one bad part refuses the whole set.",
  },

  refusal: {
    changed_elsewhere: "Your resume changed in another tab or window. This page has read it again; make your change once more.",
    invalid: "Some of this fact needs fixing.",
    already_there: "This fact is already in your resume.",
    full: `Your resume holds ${n(MAX_RESUME_FACTS)} facts, the most it can.`,
    no_such_fact: "That fact is no longer in your resume. This page has read it again.",
    empty: "Your resume is empty.",
    damaged: "Your resume or your account's keys could not be read, so nothing was changed.",
    no_room: "This account holds as many fact secrets as it can, so no new root was made.",
    nothing_chosen: "Pick at least one fact.",
    bad_choice: "That choice is not one of your facts. This page has read your resume again.",
    repeated_fact: "Two of the facts you picked are the same fact.",
    no_commitment: "Your resume has no root yet.",
    unexpected: "Something went wrong, and nothing was changed.",
  } satisfies Record<EditRefusal | ShowRefusal | "unexpected", string>,
} as const;

export const GROUP_HEADINGS: Readonly<Record<ResumeGroup, string>> = {
  summary: "Summary",
  work: "Work history",
  education: "Education",
  credentials: "Licences and certificates",
  skills: "Skills and languages",
  availability: "Availability",
  contact: "Contact details",
};

export const KIND_LABELS: Readonly<Record<ResumeFactKind, string>> = {
  headline: "Headline",
  experience: "A job you held",
  education: "A course or school",
  licence: "A licence or certificate",
  skill: "A skill",
  language: "A language",
  availability: "When you can work",
  contact: "A way to reach you",
};

/** Each field's label, by kind and field name. */
export const FIELD_LABELS: Readonly<Record<string, string>> = {
  "headline.text": "Headline",
  "experience.role": "Role",
  "experience.employer": "Employer",
  "experience.place": "Place",
  "experience.from": "Started",
  "experience.to": "Ended",
  "experience.summary": "What you did",
  "education.course": "Course or subject",
  "education.school": "School",
  "education.year": "Year finished",
  "licence.name": "Licence or certificate",
  "licence.issuer": "Issued by",
  "licence.expires": "Expires",
  "skill.name": "Skill",
  "language.name": "Language",
  "language.level": "Level",
  "availability.job_kind": "Kind of work",
  "availability.from": "Available from",
  "contact.method": "How to reach you",
  "contact.value": "Address or number",
};

/** A field's label on the reader's view, where the worker's label speaks to the worker. */
export const READER_FIELD_LABELS: Readonly<Record<string, string>> = {
  "experience.summary": "What they did",
  "contact.method": "Contact by",
};

/** A field's own hint, where it needs one beyond its type's. */
export const FIELD_HINTS: Readonly<Record<string, string>> = {
  "headline.text": "A line or two about you and your work.",
  "experience.to": "Leave it empty if you still work there.",
  "licence.expires": "Leave it empty if it does not expire.",
};

export const CHOICE_LABELS: Readonly<Record<string, string>> = {
  basic: "Basic",
  conversational: "Conversational",
  fluent: "Fluent",
  native: "Native",
  email: "Email",
  phone: "Phone",
  other: "Other",
};

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

/** The words of one fact on a line, built from its fields. */
export const FACT_WORDS = {
  at: (role: string, employer: string) => `${role} at ${employer}`,
  span: (from: string, to: string | null) => (to === null ? `from ${from}, still there` : `${from} to ${to}`),
  issuedBy: (issuer: string) => `issued by ${issuer}`,
  expires: (when: string) => `expires ${when}`,
  finished: (year: string) => `finished ${year}`,
  from: (when: string) => `from ${when}`,
} as const;
