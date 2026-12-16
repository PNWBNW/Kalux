// Check 7 on numbers alone (docs/architecture/HANDOFF.md, part 5): which deadline an offer has and
// which records an acceptance sends. Each input that must be ignored or refused sits beside a twin
// that counts, so each fails for the reason it names.

import { describe, expect, it } from "vitest";
import { JOB_DAY_BLOCKS } from "@kalux/core";
import { chooseDeadline } from "./deadline";
import { ACCEPT_WINDOW_BLOCKS } from "./window";

const DAY = JOB_DAY_BLOCKS;
const H = 70 * DAY + 5_000;
/** The whole day `n` days of blocks after the start of the day H is in. */
const day = (n: number) => (Math.floor(H / DAY) + n) * DAY;

describe("check 7: the deadline of an offer", () => {
  it("one copy: `accept` with it", () => {
    expect(chooseDeadline([day(14)], [], H)).toEqual({ ok: true, copy: 0, slip: null, deadline: day(14) });
  });

  it("a slip later than the copy: the acceptance with a slip, sent with it, also while the copy's own deadline is still ahead", () => {
    expect(chooseDeadline([day(14)], [day(30)], H)).toEqual({ ok: true, copy: 0, slip: 0, deadline: day(30) });
  });

  it("after the first deadline: the slip still counts, and the copy is the one sent with it", () => {
    const later = day(1) + 10;
    expect(chooseDeadline([day(1)], [day(30)], later)).toEqual({ ok: true, copy: 0, slip: 0, deadline: day(30) });
    // Without the slip, the same offer at the same height is past its deadline.
    expect(chooseDeadline([day(1)], [], later)).toEqual({ ok: false, reason: "past_accept_by", deadline: day(1) });
  });

  it("a slip whose deadline is not a whole day is ignored, and Accept stays with the earlier deadline; its whole-day twin counts", () => {
    expect(chooseDeadline([day(14)], [day(30) - 1], H)).toEqual({ ok: true, copy: 0, slip: null, deadline: day(14) });
    expect(chooseDeadline([day(14)], [day(30)], H)).toEqual({ ok: true, copy: 0, slip: 0, deadline: day(30) });
  });

  it("a slip 366 days or more ahead is ignored; one less than 366 days ahead counts", () => {
    const far = Math.ceil((H + 366 * DAY) / DAY) * DAY;
    expect(far - H).toBeGreaterThanOrEqual(366 * DAY);
    expect(chooseDeadline([day(14)], [far], H)).toEqual({ ok: true, copy: 0, slip: null, deadline: day(14) });
    const near = far - DAY;
    expect(near - H).toBeLessThan(366 * DAY);
    expect(chooseDeadline([day(14)], [near], H)).toEqual({ ok: true, copy: 0, slip: 0, deadline: near });
  });

  it("the latest slip that counts is taken, whatever order the slips come in", () => {
    for (const slips of [
      [day(20), day(40), day(30)],
      [day(40), day(30), day(20)],
      [day(30), day(20), day(40)],
    ]) {
      const r = chooseDeadline([day(14)], slips, H);
      expect(r).toMatchObject({ ok: true, deadline: day(40) });
      if (r.ok) expect(slips[r.slip as number]).toBe(day(40));
    }
  });

  it("two copies with different deadlines: the later one that counts, whatever order they come in", () => {
    for (const copies of [
      [day(7), day(21)],
      [day(21), day(7)],
    ]) {
      const r = chooseDeadline(copies, [], H);
      expect(r).toMatchObject({ ok: true, slip: null, deadline: day(21) });
      if (r.ok) expect(copies[r.copy]).toBe(day(21));
    }
  });

  it("a copy whose deadline does not count never hides Accept while another copy's counts; alone, the offer is bad_offer", () => {
    for (const odd of [day(21) + 1, day(400)]) {
      expect(chooseDeadline([odd, day(7)], [], H)).toEqual({ ok: true, copy: 1, slip: null, deadline: day(7) });
      expect(chooseDeadline([day(7), odd], [], H)).toEqual({ ok: true, copy: 0, slip: null, deadline: day(7) });
      expect(chooseDeadline([odd], [], H)).toEqual({ ok: false, reason: "bad_offer", deadline: null });
    }
  });

  it("a slip never makes an offer usable on its own: no copy that counts is bad_offer, a slip or not", () => {
    expect(chooseDeadline([day(14) + 7], [day(30)], H)).toEqual({ ok: false, reason: "bad_offer", deadline: null });
  });

  it("a slip is sent with the copy whose own deadline is the latest that counts", () => {
    const copies = [day(7), day(21) + 3, day(14)];
    expect(chooseDeadline(copies, [day(60)], H)).toEqual({ ok: true, copy: 2, slip: 0, deadline: day(60) });
  });

  it("a tie between a copy and a slip goes to the copy: `accept`", () => {
    expect(chooseDeadline([day(30)], [day(30)], H)).toEqual({ ok: true, copy: 0, slip: null, deadline: day(30) });
  });

  it("past_accept_by when the deadline that counts leaves ACCEPT_WINDOW_BLOCKS or fewer; one block more is open", () => {
    const d = day(2);
    expect(chooseDeadline([d], [], d - ACCEPT_WINDOW_BLOCKS)).toEqual({ ok: false, reason: "past_accept_by", deadline: d });
    expect(chooseDeadline([d], [], d - ACCEPT_WINDOW_BLOCKS - 1)).toEqual({ ok: true, copy: 0, slip: null, deadline: d });
    // With a slip, the window is measured from the slip's deadline, never the copy's.
    expect(chooseDeadline([d], [day(9)], d - 10)).toEqual({ ok: true, copy: 0, slip: 0, deadline: day(9) });
    expect(chooseDeadline([day(9) - DAY], [day(9)], day(9) - ACCEPT_WINDOW_BLOCKS)).toEqual({ ok: false, reason: "past_accept_by", deadline: day(9) });
  });
});
