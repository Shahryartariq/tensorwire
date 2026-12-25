import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { FeedStatus } from "@/lib/types";

import { FeedNote, FeedWarning } from "./FeedNote";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 24, 12);
const feed = (over: Partial<FeedStatus> = {}): FeedStatus => ({ slug: "x", ok: true, fetchedAt: NOW - HOUR / 2, stories: 12, readable: 5, ...over });
const text = (component: typeof FeedNote | typeof FeedWarning, status?: FeedStatus) =>
  renderToStaticMarkup(createElement(component, { feed: status, now: NOW })).replace(/<[^>]*>/g, "").replace(/&#x27;/g, "'");

describe("what the sources page says about a feed", () => {
  it.each([
    ["a feed with full posts", feed(), "12 stories in the last three weeks, checked 30 minutes ago. 5 with the full post, readable here."],
    ["a feed with summaries", feed({ stories: 1, readable: 0 }), "1 story in the last three weeks, checked 30 minutes ago. Summaries only."],
    ["a quiet feed", feed({ stories: 0, readable: 0 }), "0 stories in the last three weeks, checked 30 minutes ago"],
    [
      "a feed whose earlier stories are still shown",
      feed({ ok: false, stale: true, error: "Timed out", fetchedAt: NOW - 3 * HOUR, checkedAt: NOW - HOUR / 2 }),
      "Didn't load on the last check (Timed out). Showing 12 stories from 3 hours ago.",
    ],
    ["a feed with nothing to show", feed({ ok: false, error: "HTTP 403", stories: 0, readable: 0 }), "Didn't load on the last check (HTTP 403)"],
    ["no news at all", undefined, "Not loaded yet"],
  ])("%s", (_, status, expected) => {
    expect(text(FeedNote, status)).toBe(expected);
  });
});

describe("the warning on a source's own page", () => {
  it.each([
    ["is absent when the feed loaded", feed(), ""],
    ["says when a failed feed was tried", feed({ ok: false, error: "HTTP 403", stories: 0 }), "The feed didn't load 30 minutes ago."],
    [
      "says how old the stories are",
      feed({ ok: false, stale: true, error: "Timed out", fetchedAt: NOW - 3 * HOUR, checkedAt: NOW - HOUR / 2 }),
      "The feed didn't load 30 minutes ago. These stories are from 3 hours ago.",
    ],
  ])("%s", (_, status, expected) => {
    expect(text(FeedWarning, status)).toBe(expected);
  });
});
