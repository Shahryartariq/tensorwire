import "server-only";

import { unstable_cache } from "next/cache";

import { FeedError, parseFeed } from "./parse";
import { SAMPLE_NOW, sampleItems } from "./sample";
import { PRODUCTION_URL } from "./site";
import { SOURCES, sourceBySlug } from "./sources";
import { cleanArticle, readingMinutes, type ReaderText } from "./reader";
import { toStories } from "./stories";
import { safeUrl, urlKey } from "./text";
import type { FeedResult, RawItem } from "./types";

/**
 * How often the feeds are read again, in seconds. Reading and grouping 58 feeds is the expensive part
 * of the site; every page view in between reuses the result (see getWire in load.ts).
 */
export const REFRESH_SECONDS = 60 * 60;

/** A post's text rarely changes after it's published, and each reader view costs a feed download. */
const ARTICLE_SECONDS = 24 * 60 * 60;

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 10_000;
/** A feed that failed is tried once more, with more time: some take longer when they are busy. */
const RETRY_TIMEOUT_MS = 20_000;
const USER_AGENT = `Tensorwire/1.0 (+${PRODUCTION_URL}/about)`;

/** The bundled snapshot instead of live feeds. Never in Vercel production. */
export function usingSampleData(): boolean {
  return process.env.NEWS_SAMPLE_DATA === "1" && process.env.VERCEL_ENV !== "production";
}

function reason(error: unknown): string {
  if (error instanceof FeedError) return error.message;
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return "Timed out";
  if (error instanceof Error && /^HTTP \d{3}$/.test(error.message)) return error.message;
  return "Could not be read";
}

/** Failures that often pass by themselves. A refusal or a page that isn't a feed gives the same answer again. */
const MAY_PASS = /^(Timed out|Could not be read|HTTP 5\d{2})$/;

/** Downloads one feed's XML. Throws on network errors, HTTP errors and oversized feeds. */
async function fetchFeed(url: string, timeout = TIMEOUT_MS): Promise<string> {
  const response = await fetch(url, {
    headers: {
      "user-agent": USER_AGENT,
      accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.1",
    },
    signal: AbortSignal.timeout(timeout),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) throw new FeedError("Feed is too large");
  return readCapped(response, MAX_BYTES);
}

/**
 * The body as text, stopping as soon as it passes `max` bytes. A missing or wrong
 * Content-Length can't make the server hold a huge response in memory.
 */
export async function readCapped(response: Response, max: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new FeedError("Feed is too large");
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** Reads and cleans one feed. Never throws: a failure is reported in the result. */
export async function readFeed(slug: string, timeout?: number): Promise<FeedResult> {
  const source = sourceBySlug(slug);
  const fetchedAt = Date.now();
  if (!source) return { slug, ok: false, fetchedAt, stories: [], error: "Unknown source" };
  try {
    const xml = await fetchFeed(source.feed, timeout);
    return { slug, ok: true, fetchedAt, stories: toStories(source, parseFeed(xml), fetchedAt) };
  } catch (error) {
    console.error(`[feeds] ${slug}: ${reason(error)}`);
    return { slug, ok: false, fetchedAt, stories: [], error: reason(error) };
  }
}

/**
 * The text of one story for the reader view, from its source's feed. Null when the story is no
 * longer in the feed or the feed carries only a summary. Throws when the feed can't be read, so a
 * failure is never cached.
 */
async function readArticle(slug: string, url: string): Promise<ReaderText | null> {
  const source = sourceBySlug(slug);
  if (!source) return null;
  const items: RawItem[] = usingSampleData() ? sampleItems(slug) : parseFeed(await fetchFeed(source.feed));
  const key = urlKey(url);
  const item = items.find((i) => {
    const link = safeUrl(i.link, source.homepage);
    return link !== null && urlKey(link) === key;
  });
  if (!item?.body || !readingMinutes(item.body, url)) return null;
  return cleanArticle(item.body, url);
}

/** Articles are cached for a day: a post's text rarely changes, and each one is a feed download. */
const cachedArticle = unstable_cache(readArticle, ["article", "v1"], { revalidate: ARTICLE_SECONDS, tags: ["articles"] });

/** A story's text for the reader view, or null when there's nothing to show. Never throws. */
export async function getArticle(slug: string, url: string): Promise<ReaderText | null> {
  try {
    return await (usingSampleData() ? readArticle(slug, url) : cachedArticle(slug, url));
  } catch (error) {
    console.error(`[reader] ${slug}: ${reason(error)}`);
    return null;
  }
}

/**
 * Runs `task` over `items` with at most `limit` running at once, keeping the order. Reading dozens
 * of feeds at the same time makes large ones time out: parsing the others holds up their downloads.
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** How many feeds are downloaded at once. */
const CONCURRENT_FEEDS = 8;

/**
 * Every source's latest stories, read now, and the time they count as "now". Called once per
 * refresh by the cached wire, so the feeds themselves aren't cached separately.
 */
export async function readAllFeeds(): Promise<{ now: number; sample: boolean; feeds: FeedResult[] }> {
  if (usingSampleData()) {
    const feeds = SOURCES.map((source) => ({
      slug: source.slug,
      ok: true,
      fetchedAt: SAMPLE_NOW,
      stories: toStories(source, sampleItems(source.slug), SAMPLE_NOW),
    }));
    return { now: SAMPLE_NOW, sample: true, feeds };
  }
  const first = await mapLimit(SOURCES, CONCURRENT_FEEDS, (source) => readFeed(source.slug));
  // When most feeds fail, the problem is on our side and trying them all again won't help.
  const again = first.filter((feed) => !feed.ok && MAY_PASS.test(feed.error ?? ""));
  if (again.length === 0 || again.length >= first.length / 2) return { now: Date.now(), sample: false, feeds: first };
  const second = new Map((await mapLimit(again, CONCURRENT_FEEDS, (feed) => readFeed(feed.slug, RETRY_TIMEOUT_MS))).map((feed) => [feed.slug, feed]));
  const feeds = first.map((feed) => second.get(feed.slug) ?? feed);
  return { now: Date.now(), sample: false, feeds };
}
