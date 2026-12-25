import "server-only";

import { unstable_cache } from "next/cache";
import { cache } from "react";

import { clusterStories, toCluster } from "./cluster";
import { REFRESH_SECONDS, readAllFeeds, usingSampleData } from "./feeds";
import { SOURCES } from "./sources";
import { MAX_AGE } from "./stories";
import { urlKey } from "./text";
import type { Cluster, FeedResult, FeedStatus, Source, Story, TopicSlug, Wire } from "./types";

const SOURCE_MAP = new Map(SOURCES.map((s) => [s.slug, s]));

/** What the cache keeps: every story once, the groups as positions in that list, and how each feed did. */
export interface StoredWire {
  stories: Story[];
  groups: number[][];
  feeds: FeedStatus[];
}

/**
 * The Data Cache refuses entries over 2 MB, and then every page view would read and group the feeds
 * again. A full wire is about 1 MB; past this size the oldest stories are left out.
 */
export const STORED_LIMIT = 1_500_000;

/** Every story once, newest first. The same URL from two feeds is shown under the first source. */
function uniqueStories(feeds: FeedResult[]): Story[] {
  const seen = new Set<string>();
  const stories: Story[] = [];
  for (const feed of feeds) {
    for (const story of feed.stories) {
      const key = urlKey(story.url);
      if (seen.has(key)) continue;
      seen.add(key);
      stories.push(story);
    }
  }
  return stories.sort((a, b) => b.publishedAt - a.publishedAt);
}

/** Groups the stories and packs the result for the cache. */
export function packWire(feeds: FeedResult[], limit = STORED_LIMIT): StoredWire {
  const status: FeedStatus[] = feeds.map(({ stories, ...feed }) => ({
    ...feed,
    stories: stories.length,
    readable: stories.filter((story) => story.read).length,
  }));
  let stories = uniqueStories(feeds);
  for (;;) {
    const position = new Map(stories.map((story, i) => [story, i]));
    const groups = clusterStories(stories, SOURCE_MAP).map((c) => c.stories.map((story) => position.get(story)!));
    const stored = { stories, groups, feeds: status };
    const size = JSON.stringify(stored).length;
    if (size <= limit || stories.length <= 100) return stored;
    console.warn(`[wire] ${size} bytes is too much to cache; leaving out the oldest stories`);
    stories = stories.slice(0, Math.floor(stories.length * 0.9));
  }
}

/** The wire for one request, rebuilt from what the cache keeps. */
export function unpackWire(stored: StoredWire, now: number, sample: boolean): Wire {
  const clusters = stored.groups.map((group) => toCluster(group.map((i) => stored.stories[i])));
  return { now, sample, stories: stored.stories, clusters, feeds: stored.feeds };
}

/**
 * A feed that didn't load keeps the stories it had in the previous copy, marked as stale, so a
 * source that times out once doesn't vanish for an hour. Stories past three weeks still go.
 */
export function withLastGood(feeds: FeedResult[], previous: StoredWire | null, now: number): FeedResult[] {
  if (!previous) return feeds;
  return feeds.map((attempt) => {
    if (attempt.ok) return attempt;
    const state = previous.feeds.find((f) => f.slug === attempt.slug);
    const stories = previous.stories.filter((s) => s.source === attempt.slug && now - s.publishedAt <= MAX_AGE);
    if (!state || stories.length === 0) return attempt;
    return { ...attempt, stories, stale: true, fetchedAt: state.fetchedAt, checkedAt: attempt.fetchedAt };
  });
}

/** The copy this server last served. A refresh runs right after a view of the old copy, so it's there by then. */
let previous: StoredWire | null = null;

/**
 * Reads every feed and groups the stories. Throws when most feeds failed (a network problem on our
 * side rather than the sources'): the cache then keeps serving the last good wire.
 */
async function buildWire(): Promise<StoredWire> {
  const { now, feeds } = await readAllFeeds();
  const loaded = feeds.filter((f) => f.ok).length;
  if (loaded < feeds.length / 2) throw new Error(`only ${loaded} of ${feeds.length} feeds loaded`);
  return packWire(withLastGood(feeds, previous, now));
}

/** After a refresh that failed, how long before the next view may start another. */
const PAUSE_MS = 60_000;

let refreshing: Promise<StoredWire> | null = null;
let failure: { error: unknown; at: number } | null = null;

/**
 * One refresh at a time. The Data Cache starts one for every view of an old copy, and again on every
 * view while refreshes fail; without this, a busy minute would mean thousands of feed downloads.
 */
function refreshWire(): Promise<StoredWire> {
  if (refreshing) return refreshing;
  if (failure && Date.now() - failure.at < PAUSE_MS) return Promise.reject(failure.error);
  refreshing = buildWire()
    .then((stored) => {
      failure = null;
      return stored;
    })
    .catch((error: unknown) => {
      failure = { error, at: Date.now() };
      throw error;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/**
 * Grouping a thousand stories compares every pair, a few hundred milliseconds of CPU, so it runs once
 * per refresh and not per page view. When the copy is older than an hour, the next view still gets it
 * at once and the feeds are read again in the background.
 *
 * Next.js puts the function's source text in the cache key, and pages and route handlers are bundled
 * apart with other variable names, so each would keep its own copy and read every feed for it. A bound
 * function has the same text everywhere. The key is then only "v1": change it when StoredWire changes.
 */
const cachedWire = unstable_cache(refreshWire.bind(null), ["wire", "v1"], { revalidate: REFRESH_SECONDS, tags: ["feeds"] });

/** The sample never changes, so it's grouped once per server. */
let sampleWire: Promise<Wire> | null = null;

async function buildSampleWire(): Promise<Wire> {
  const { now, feeds } = await readAllFeeds();
  return unpackWire(packWire(feeds), now, true);
}

/** All stories, grouped, once per request. */
export const getWire = cache(async (): Promise<Wire> => {
  if (usingSampleData()) return (sampleWire ??= buildSampleWire());
  try {
    previous = await cachedWire();
    return unpackWire(previous, Date.now(), false);
  } catch (error) {
    // No copy yet and the feeds didn't load: the pages say so, and the next view tries again.
    console.error(`[wire] ${error instanceof Error ? error.message : "could not be built"}`);
    return { now: Date.now(), sample: false, stories: [], clusters: [], feeds: [] };
  }
});

export function inTopic(cluster: Cluster, topic: TopicSlug): boolean {
  return cluster.stories.some((story) => story.topics.includes(topic));
}

export function fromSource(cluster: Cluster, slug: string): boolean {
  return cluster.sources.includes(slug);
}

/**
 * A source's own page: its headline and the time it published on each story it reported, newest
 * first, with the rest of the coverage under it.
 */
export function seenFrom(clusters: Cluster[], slug: string): Cluster[] {
  return clusters
    .filter((cluster) => fromSource(cluster, slug))
    .map((cluster) => {
      const own = cluster.stories.find((story) => story.source === slug)!;
      const stories = [own, ...cluster.stories.filter((story) => story !== own)];
      return { ...cluster, lead: own, stories, latest: own.publishedAt };
    })
    .sort((a, b) => b.latest - a.latest);
}

/** Lab and company posts only. */
export function official(cluster: Cluster): boolean {
  return cluster.stories.some((story) => SOURCE_MAP.get(story.source)?.kind === "lab");
}

/** Lower case, without accents, and with every kind of hyphen as "-", so a search matches however it's typed. */
const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").replace(/\p{Pd}/gu, "-").toLowerCase();
const APOSTROPHES = /['’‘ʼ]/g;

/** The words of a search: up to 8, two characters or more, letters, digits and . + # - only. */
export function searchWords(query: string): string[] {
  return fold(query)
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}.+#-]/gu, "").replace(/^-+|[.-]+$/g, ""))
    .filter((w) => w.length > 1)
    .slice(0, 8);
}

const nameKey = (text: string) => searchWords(text).join(" ").replace(/^the /, "");

/** The source whose whole name was searched: "The Verge", "verge" and "bens bites", but not "verge gemini". */
export function sourceNamed(query: string): Source | undefined {
  const key = nameKey(query);
  return key ? SOURCES.find((source) => nameKey(source.name) === key) : undefined;
}

// "." and "+" are special in a regular expression. "gpt-5" also finds "GPT 5".
const pattern = (word: string) => word.replace(/[.+]/g, "\\$&").replace(/-/g, "[\\s-]");

/**
 * Stories whose headline or summary has every word, each at the start of a word: "agent" finds
 * "agents" and "AI-agent", "ai" finds "AI" but not "said".
 */
export function search(clusters: Cluster[], query: string): Cluster[] {
  const words = searchWords(query);
  if (words.length === 0) return [];
  const patterns = words.map((word) => new RegExp(`(?<![\\p{L}\\p{N}])${pattern(word)}`, "u"));
  return clusters.filter((cluster) =>
    cluster.stories.some((story) => {
      const text = fold(`${story.title} ${story.summary ?? ""}`);
      // Both ways of writing "O'Reilly": as two words, and as the search has it, without the apostrophe.
      const haystack = `${text} ${text.replace(APOSTROPHES, "")}`;
      return patterns.every((word) => word.test(haystack));
    }),
  );
}
