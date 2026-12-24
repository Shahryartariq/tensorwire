import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { packWire, withLastGood } from "./load";
import { SAMPLE_NOW, sampleItems } from "./sample";
import { SOURCES } from "./sources";
import { MAX_AGE, toStories } from "./stories";
import type { FeedResult } from "./types";

const HOUR = 3_600_000;

// The Data Cache as Next.js runs it: an entry past its time is returned at once and rebuilt behind it,
// a rebuild that throws leaves the old entry in place, and nothing is shared between two visitors.
const dataCache = vi.hoisted(() => ({ entry: null as { value: unknown; at: number } | null, rebuild: Promise.resolve() as Promise<unknown>, key: "" }));
vi.mock("next/cache", () => ({
  unstable_cache: (build: () => Promise<unknown>, key: string[], { revalidate }: { revalidate: number }) => async () => {
    // Next.js puts the function's source text in the key.
    dataCache.key = `${build.toString()}-${key.join(",")}`;
    const store = async () => {
      const value = JSON.parse(JSON.stringify(await build()));
      dataCache.entry = { value, at: Date.now() };
      return value;
    };
    if (!dataCache.entry) return store();
    if (Date.now() - dataCache.entry.at > revalidate * 1000) dataCache.rebuild = store().catch(() => {});
    return dataCache.entry.value;
  },
}));

const rss = (feed: string) => `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>
<item><title>A new AI model announced by ${feed.length}</title><link>${new URL(feed).origin}/post</link><category>AI &amp; ML</category><category>ai</category>
<pubDate>${new Date(Date.now() - HOUR).toUTCString()}</pubDate><description>A long enough description of the new AI model release.</description></item>
</channel></rss>`;

/** A stand-in for the internet. `down` answers for the feeds that have trouble. */
function internet(down: (url: string, attempt: number) => Response | Error | null = () => null) {
  const attempts = new Map<string, number>();
  const fetch = vi.fn(async (url: string) => {
    const attempt = (attempts.get(url) ?? 0) + 1;
    attempts.set(url, attempt);
    await new Promise((done) => setTimeout(done, 1));
    const trouble = down(url, attempt);
    if (trouble instanceof Error) throw trouble;
    return trouble ?? new Response(rss(url));
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, attempts };
}

const timeout = () => Object.assign(new Error("t"), { name: "TimeoutError" });
const HN = SOURCES.find((s) => s.slug === "hacker-news")!.feed;

/** A server that has just started: no copy in memory. The Data Cache outlives it. */
async function newServer() {
  vi.resetModules();
  return import("./load");
}

beforeEach(() => {
  dataCache.entry = null;
  vi.stubEnv("NEWS_SAMPLE_DATA", "");
  vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 24, 12) });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a feed that has a bad moment", () => {
  it.each([
    ["times out", () => timeout()],
    ["can't be reached", () => new TypeError("fetch failed")],
    ["answers with a server error", () => new Response("", { status: 502 })],
  ])("is tried a second time when it %s", async (_, trouble) => {
    const { attempts } = internet((url, attempt) => (url === HN && attempt === 1 ? trouble() : null));
    const { getWire } = await newServer();
    const wire = await getWire();
    expect(wire.feeds.find((f) => f.slug === "hacker-news")).toMatchObject({ ok: true, stories: 1 });
    expect(attempts.get(HN)).toBe(2);
    expect([...attempts.values()].filter((n) => n > 1)).toHaveLength(1);
  });

  it("is not tried again when it refuses, or when it isn't a feed", async () => {
    const { attempts } = internet((url) => (url === HN ? new Response("", { status: 403 }) : url === SOURCES[0].feed ? new Response("<html>") : null));
    const { getWire } = await newServer();
    const wire = await getWire();
    expect(wire.feeds.filter((f) => !f.ok).map((f) => f.error)).toEqual(["Not an RSS or Atom feed", "HTTP 403"]);
    expect([...attempts.values()].every((n) => n === 1)).toBe(true);
  });

  it("doesn't double the requests when nothing loads", async () => {
    const { fetch } = internet(() => timeout());
    const { getWire } = await newServer();
    expect((await getWire()).stories).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(SOURCES.length);
  });

  it("keeps its stories on the site, on a server that has just started too", async () => {
    internet();
    await (await newServer()).getWire();

    vi.setSystemTime(Date.now() + 2 * HOUR);
    const { getWire } = await newServer();
    internet((url) => (url === HN ? timeout() : null));
    await getWire();
    await dataCache.rebuild;

    const wire = await getWire();
    const feed = wire.feeds.find((f) => f.slug === "hacker-news")!;
    expect(feed).toMatchObject({ ok: false, stale: true, error: "Timed out", stories: 1, fetchedAt: Date.now() - 2 * HOUR });
    expect(wire.stories.some((s) => s.source === "hacker-news")).toBe(true);
    expect(wire.feeds.filter((f) => f.ok)).toHaveLength(SOURCES.length - 1);
  });
});

describe("many visitors at once", () => {
  it("read the feeds once between them, on an empty cache", async () => {
    const { fetch } = internet();
    const { getWire } = await newServer();
    const wires = await Promise.all(Array.from({ length: 20 }, () => getWire()));
    expect(fetch).toHaveBeenCalledTimes(SOURCES.length);
    expect(wires.every((w) => w.stories.length === wires[0].stories.length && w.stories.length > 0)).toBe(true);
  });

  it("read the feeds once between them, when the copy is an hour old", async () => {
    internet();
    const { getWire } = await newServer();
    await getWire();
    vi.setSystemTime(Date.now() + HOUR + 1000);
    const { fetch } = internet();
    await Promise.all(Array.from({ length: 20 }, () => getWire()));
    await dataCache.rebuild;
    expect(fetch).toHaveBeenCalledTimes(SOURCES.length);
  });

  it("share one copy between the pages, the RSS feed and the sitemap", async () => {
    internet();
    await (await newServer()).getWire();
    // Pages and route handlers are bundled apart, so the same function has other variable names in each
    // and would give each its own copy, with its own download of every feed.
    expect(dataCache.key).toBe("function () { [native code] }-wire,v1");
  });

  it("don't hammer the feeds during an outage, and get news again soon after it", async () => {
    const { fetch } = internet(() => timeout());
    const { getWire } = await newServer();
    for (let i = 0; i < 5; i++) expect((await getWire()).stories).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(SOURCES.length);

    internet();
    vi.setSystemTime(Date.now() + 61_000);
    expect((await getWire()).stories.length).toBeGreaterThan(0);
  });
});

describe("the last good copy", () => {
  const sampleFeeds = (): FeedResult[] =>
    SOURCES.map((source) => ({ slug: source.slug, ok: true, fetchedAt: SAMPLE_NOW, stories: toStories(source, sampleItems(source.slug), SAMPLE_NOW) }));
  const previous = packWire(sampleFeeds());
  const slug = previous.feeds.find((f) => f.stories > 1)!.slug;
  const failed = (feeds: FeedResult[]) =>
    feeds.map((f) => (f.slug === slug ? { slug, ok: false, fetchedAt: SAMPLE_NOW + HOUR, stories: [], error: "HTTP 403" } : f));

  it("fills in for a feed that failed, with when it loaded and when it was tried", () => {
    const feed = withLastGood(failed(sampleFeeds()), previous, SAMPLE_NOW).find((f) => f.slug === slug)!;
    expect(feed).toMatchObject({ ok: false, stale: true, error: "HTTP 403", fetchedAt: SAMPLE_NOW, checkedAt: SAMPLE_NOW + HOUR });
    expect(feed.stories.map((s) => s.id)).toEqual(previous.stories.filter((s) => s.source === slug).map((s) => s.id));
  });

  it("keeps the time the feed last loaded, refresh after refresh", () => {
    const once = packWire(withLastGood(failed(sampleFeeds()), previous, SAMPLE_NOW));
    const twice = withLastGood(failed(sampleFeeds()), once, SAMPLE_NOW).find((f) => f.slug === slug)!;
    expect(twice).toMatchObject({ stale: true, fetchedAt: SAMPLE_NOW });
    expect(twice.stories.length).toBeGreaterThan(0);
  });

  it("still lets stories go after three weeks, and is nothing without a previous copy", () => {
    const later = withLastGood(failed(sampleFeeds()), previous, SAMPLE_NOW + MAX_AGE + 1).find((f) => f.slug === slug)!;
    expect(later).toMatchObject({ ok: false, stories: [] });
    expect(later.stale).toBeUndefined();
    const none = withLastGood(failed(sampleFeeds()), null, SAMPLE_NOW).find((f) => f.slug === slug)!;
    expect(none).toEqual({ slug, ok: false, fetchedAt: SAMPLE_NOW + HOUR, stories: [], error: "HTTP 403" });
  });
});
