// ---------------------------------------------------------------------------
// The marketplace's closed lists. Their codes are what Kalux's programs will
// store and check, so they are fixed from now on: the README lists them, and
// vocabulary.test.ts fails if any changes.
// ---------------------------------------------------------------------------

import { closedList } from "./codes";

/** What an account is. A customer and a worker are both people. */
export const ACCOUNT_KINDS = closedList([
  { key: "business", code: 1, label: "Business" },
  { key: "person", code: 2, label: "Person" },
] as const);
export type AccountKind = (typeof ACCOUNT_KINDS.keys)[number];

/**
 * Fields of work: trades and services done locally. Code 0 means none (a
 * person's name, or a posting that names no field). A business names one.
 */
export const FIELDS_OF_WORK = closedList([
  { key: "none", code: 0, label: "None" },
  { key: "general-construction", code: 1, label: "General construction" },
  { key: "carpentry", code: 2, label: "Carpentry" },
  { key: "electrical", code: 3, label: "Electrical" },
  { key: "plumbing", code: 4, label: "Plumbing" },
  { key: "heating-cooling", code: 5, label: "Heating and cooling" },
  { key: "roofing", code: 6, label: "Roofing" },
  { key: "painting", code: 7, label: "Painting and decorating" },
  { key: "masonry", code: 8, label: "Masonry and concrete" },
  { key: "flooring", code: 9, label: "Flooring and tiling" },
  { key: "landscaping", code: 10, label: "Landscaping and gardening" },
  { key: "cleaning", code: 11, label: "Cleaning" },
  { key: "pest-control", code: 12, label: "Pest control" },
  { key: "home-repair", code: 13, label: "Home repair and maintenance" },
  { key: "moving", code: 14, label: "Moving and hauling" },
  { key: "auto-repair", code: 15, label: "Auto repair" },
  { key: "trucking", code: 16, label: "Trucking and delivery" },
  { key: "warehousing", code: 17, label: "Warehousing and logistics" },
  { key: "manufacturing", code: 18, label: "Manufacturing" },
  { key: "welding", code: 19, label: "Welding and metalwork" },
  { key: "farming", code: 20, label: "Farming and ranching" },
  { key: "tree-care", code: 21, label: "Forestry and tree care" },
  { key: "food-service", code: 22, label: "Restaurants and food service" },
  { key: "catering", code: 23, label: "Catering and baking" },
  { key: "lodging", code: 24, label: "Hotels and lodging" },
  { key: "retail", code: 25, label: "Shops and retail" },
  { key: "health-care", code: 26, label: "Health care" },
  { key: "home-care", code: 27, label: "Home care and caregiving" },
  { key: "childcare", code: 28, label: "Childcare" },
  { key: "teaching", code: 29, label: "Teaching and tutoring" },
  { key: "beauty", code: 30, label: "Hair and beauty" },
  { key: "fitness", code: 31, label: "Fitness and wellness" },
  { key: "pet-care", code: 32, label: "Pet care" },
  { key: "office", code: 33, label: "Office and administration" },
  { key: "bookkeeping", code: 34, label: "Bookkeeping and accounting" },
  { key: "legal", code: 35, label: "Legal services" },
  { key: "computers", code: 36, label: "Computers and IT" },
  { key: "design", code: 37, label: "Web and graphic design" },
  { key: "marketing", code: 38, label: "Marketing and sales" },
  { key: "photography", code: 39, label: "Photography and video" },
  { key: "events", code: 40, label: "Events and entertainment" },
  { key: "security-services", code: 41, label: "Security services" },
  { key: "tailoring", code: 42, label: "Sewing and tailoring" },
] as const);
export type FieldOfWork = (typeof FIELDS_OF_WORK.keys)[number];

/** The kind of job a posting offers. */
export const JOB_KINDS = closedList([
  { key: "full-time", code: 1, label: "Full-time" },
  { key: "part-time", code: 2, label: "Part-time" },
  { key: "seasonal", code: 3, label: "Seasonal" },
  { key: "contract", code: 4, label: "Contract" },
  { key: "temporary", code: 5, label: "Temporary" },
  { key: "apprenticeship", code: 6, label: "Apprenticeship" },
] as const);
export type JobKind = (typeof JOB_KINDS.keys)[number];

/** Where the work is done. */
export const PLACE_TYPES = closedList([
  { key: "on-site", code: 1, label: "On site" },
  { key: "remote", code: 2, label: "Remote" },
  { key: "hybrid", code: 3, label: "Hybrid" },
] as const);
export type PlaceType = (typeof PLACE_TYPES.keys)[number];

/**
 * How pay is given: the codes, in order, that kalux_jobs_v1 checks (the comment
 * on `Facts.pay_type`). With "not-shown" a posting carries no amounts.
 */
export const PAY_TYPES = closedList([
  { key: "not-shown", code: 0, label: "Not shown" },
  { key: "hourly", code: 1, label: "An hour" },
  { key: "daily", code: 2, label: "A day" },
  { key: "weekly", code: 3, label: "A week" },
  { key: "monthly", code: 4, label: "A month" },
  { key: "yearly", code: 5, label: "A year" },
  { key: "whole-job", code: 6, label: "For the whole job" },
] as const);
export type PayType = (typeof PAY_TYPES.keys)[number];
