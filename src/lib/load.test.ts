import { describe, expect, it, vi } from "vitest";

import robots from "@/app/robots";

import { clusterStories, toCluster } from "./cluster";
import { STORED_LIMIT, getWire, packWire, seenFrom, unpackWire } from "./load";
import { SAMPLE_NOW, sampleItems } from "./sample";
import { SOURCES } from "./sources";
import { PER_SOURCE, toStories } from "./stories";
import type { FeedResult, RawItem, Source, Story } from "./types";

const SOURCE_MAP = new Map(SOURCES.map((s) => [s.slug, s]));

function sampleFeeds(): FeedResult[] {
  return SOURCES.map((source) => ({
    slug: source.slug,
    ok: true,
    fetchedAt: SAMPLE_NOW,
    stories: toStories(source, sampleItems(source.slug), SAMPLE_NOW),
  }));
}

describe("the cached wire", () => {
  it("comes back with the same groups, in the same order, as grouping the stories directly", () => {
    const feeds = sampleFeeds();
    const stored = packWire(feeds);
    // Survives the Data Cache's JSON round trip.
    const wire = unpackWire(JSON.parse(JSON.stringify(stored)), SAMPLE_NOW, false);
    const direct = clusterStories(stored.stories, SOURCE_MAP);
    expect(wire.clusters.map((c) => c.stories.map((s) => s.id))).toEqual(direct.map((c) => c.stories.map((s) => s.id)));
    expect(wire.clusters.map((c) => [c.id, c.sources, c.latest, c.topics])).toEqual(
      direct.map((c) => [c.id, c.sources, c.latest, c.topics]),
    );
    expect(wire.clusters.some((c) => c.sources.length > 1)).toBe(true);
  });

  it("keeps every story once, newest first", () => {
    const feeds = sampleFeeds();
    const twice = { ...feeds[1], slug: "copy", stories: feeds[0].stories };
    const { stories } = packWire([...feeds, twice]);
    expect(new Set(stories.map((s) => s.url)).size).toBe(stories.length);
    expect(stories.map((s) => s.publishedAt)).toEqual([...stories.map((s) => s.publishedAt)].sort((a, b) => b - a));
  });

  it("keeps how each feed did without a second copy of its stories", () => {
    const feeds = sampleFeeds();
    feeds[0] = { slug: feeds[0].slug, ok: false, fetchedAt: SAMPLE_NOW, stories: [], error: "HTTP 429" };
    const stored = packWire(feeds);
    expect(stored.feeds[0]).toEqual({ slug: feeds[0].slug, ok: false, fetchedAt: SAMPLE_NOW, error: "HTTP 429", stories: 0, readable: 0 });
    const withText = stored.feeds.find((f) => f.readable > 0)!;
    const source = feeds.find((f) => f.slug === withText.slug)!;
    expect(withText).toMatchObject({ ok: true, stories: source.stories.length, readable: source.stories.filter((s) => s.read).length });
  });

  it("stays under the Data Cache's 2 MB limit by leaving out the oldest stories", () => {
    const feeds = sampleFeeds();
    const full = packWire(feeds);
    expect(JSON.stringify(full).length).toBeLessThan(STORED_LIMIT);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const limit = JSON.stringify(full).length * 0.95;
    const small = packWire(feeds, limit);
    expect(JSON.stringify(small).length).toBeLessThanOrEqual(limit);
    expect(small.stories.length).toBeLessThan(full.stories.length);
    expect(small.stories).toEqual(full.stories.slice(0, small.stories.length));
    vi.restoreAllMocks();
  });

  it("fits a full wire: 58 feeds of 30 long stories", () => {
    const long = (n: number) => "word ".repeat(n).trim();
    const source = SOURCES[0];
    const feeds: FeedResult[] = SOURCES.map((s, f) => ({
      slug: s.slug,
      ok: true,
      fetchedAt: SAMPLE_NOW,
      stories: Array.from({ length: PER_SOURCE }, (_, i) => ({
        id: `${f}x${i}`,
        source: s.slug,
        title: `${long(14)} ${f} ${i}`,
        url: `https://www.example-${source.slug}.com/${"path/".repeat(20)}${f}-${i}`,
        publishedAt: SAMPLE_NOW - (f * PER_SOURCE + i) * 60_000,
        summary: long(44),
        topics: ["models", "research", "agents"],
        discussion: `https://news.ycombinator.com/item?id=${f}${i}`,
        read: 5,
      })),
    }));
    const stored = packWire(feeds);
    expect(stored.stories).toHaveLength(SOURCES.length * PER_SOURCE);
    expect(JSON.stringify(stored).length).toBeLessThan(STORED_LIMIT);
  });

  it("uses the bundled sample without the network", async () => {
    vi.stubEnv("NEWS_SAMPLE_DATA", "1");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const wire = await getWire();
    expect(wire.sample).toBe(true);
    expect(wire.clusters.length).toBeGreaterThan(50);
    expect(wire.feeds).toHaveLength(SOURCES.length);
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
});

describe("a source's own page", () => {
  const story = (source: string, publishedAt: number, title: string): Story => ({ id: title, source, title, url: `https://${source}.example.com/${publishedAt}`, publishedAt, topics: [] });
  const wired = story("wired", 1000, "Wired's headline");
  const verge = story("the-verge", 9000, "The Verge's headline");
  const later = story("wired", 5000, "A later story");

  it("shows the source's headline with the time the source published it, newest first", () => {
    // The Verge followed eight seconds later, so on the front page the group counts as the newest.
    const clusters = [toCluster([wired, verge]), toCluster([later])];
    expect(clusters[0].latest).toBe(9000);
    const seen = seenFrom(clusters, "wired");
    expect(seen.map((c) => [c.lead.title, c.latest])).toEqual([["A later story", 5000], ["Wired's headline", 1000]]);
    expect(seen[1].stories).toEqual([wired, verge]);
  });

  it("puts the source's report first when another one leads the story", () => {
    const [cluster] = seenFrom([toCluster([verge, wired])], "wired");
    expect(cluster.lead).toBe(wired);
    expect(cluster.stories).toEqual([wired, verge]);
    expect(seenFrom([toCluster([verge])], "wired")).toEqual([]);
  });
});

describe("reading time", () => {
  const source: Source = { slug: "t", name: "T", homepage: "https://example.com/", feed: "https://example.com/feed", kind: "press", about: "T." };
  const post = (i: number): RawItem => ({
    title: `Story number ${i} about a model`,
    link: `https://example.com/${i}`,
    date: SAMPLE_NOW - i * 60_000,
    summary: "A summary that is long enough to be shown under the headline.",
    body: `<p>${"word ".repeat(400)}</p>`,
    categories: [],
  });

  it("is worked out for the stories kept, newest first", () => {
    const stories = toStories(source, Array.from({ length: PER_SOURCE + 10 }, (_, i) => post(i)), SAMPLE_NOW);
    expect(stories).toHaveLength(PER_SOURCE);
    expect(stories.every((s) => s.read === 2)).toBe(true);
    expect(stories[0].url).toBe("https://example.com/0");
  });
});

describe("robots.txt", () => {
  it("keeps crawlers off reader views, search results and older-story pages", () => {
    const rules = robots().rules;
    expect(rules).toEqual([{ userAgent: "*", allow: "/", disallow: ["/read/", "/search", "/*?page="] }]);
  });
});
