import { tokens, words } from "./text";
import type { Cluster, Source, Story, TopicSlug } from "./types";

const HOUR = 3_600_000;

/** Stories further apart than this are never the same news. */
const WINDOW = 72 * HOUR;

interface Prepared {
  story: Story;
  title: Set<string>;
  all: Set<string>;
  /** The words of the publisher's own name: "Hugging Face" in a Hugging Face post says who wrote it, not what it's about. */
  own: Set<string>;
  digest: boolean;
  lab: boolean;
}

function shared(a: Set<string>, b: Set<string>): string[] {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  const out: string[] = [];
  for (const word of small) if (large.has(word)) out.push(word);
  return out;
}

/** What the wire knows about how common each word is. */
export interface WordStats {
  /** A word only these two stories use: it appears in exactly two stories on the whole wire. */
  exclusive: (word: string) => boolean;
  /** A word few headlines use ("Hydrogen", "healthcare"), unlike "Google", "Gemini" or "launches". */
  rare: (word: string) => boolean;
  /** A name ("Hydrogen", "Lyria") rather than an ordinary word ("healthcare", "asking"). */
  name: (word: string) => boolean;
  /** A word that is fairly uncommon ("decision", "API"): a few dozen headlines at most. */
  uncommon: (word: string) => boolean;
}

/**
 * Two stories report the same news when:
 * - their headlines share a rare name and at least one more word, and the shared words make up a fifth
 *   of the headlines ("Gemini 4 Hydrogen" in both), or they share two rare names; or
 * - their headlines share a rare word of any kind plus another and those make up a third of the
 *   headlines, or three words with a fairly uncommon one among them that make up nearly a third
 *   ("Gemini Decisions API"); or
 * - they share at least two words that no other story on the wire uses ("Pando", "FlashProve").
 *   A shared word counts 2 when it is in both headlines, 1 when it is in one, and 0.5 when it is
 *   only in the summaries; the total must reach 2.
 * Common words alone never match: "Google launches Gemini …" twice can be two different launches,
 * and "AI agents are asking questions" isn't "Lenders are asking tough questions".
 */
export function sameNews(a: Prepared, b: Prepared, words: WordStats): boolean {
  if (a.story.source === b.story.source) return false;
  if (a.digest || b.digest) return false;
  if (Math.abs(a.story.publishedAt - b.story.publishedAt) > WINDOW) return false;

  const inTitles = shared(a.title, b.title);
  if (inTitles.length >= 2) {
    const share = inTitles.length / (a.title.size + b.title.size - inTitles.length);
    const rare = inTitles.filter((word) => words.rare(word) && !a.own.has(word) && !b.own.has(word));
    const names = rare.filter(words.name);
    if (names.length >= 2 || (names.length === 1 && share >= 0.2)) return true;
    if (rare.length >= 1 && share >= 1 / 3) return true;
    if (inTitles.length >= 3 && inTitles.some(words.uncommon) && share >= 0.3) return true;
  }

  const only = shared(a.all, b.all).filter(words.exclusive);
  if (only.length < 2) return false;
  const score = only.reduce((sum, word) => {
    const titles = Number(a.title.has(word)) + Number(b.title.has(word));
    return sum + (titles === 2 ? 2 : titles === 1 ? 1 : 0.5);
  }, 0);
  return score >= 2;
}

function prepare(story: Story, source: Source | undefined): Prepared {
  const title = new Set(tokens(story.title));
  return {
    story,
    title,
    all: new Set([...title, ...tokens(story.summary ?? "")]),
    own: new Set(tokens(source?.name ?? "")),
    digest: source?.digest === true,
    lab: source?.kind === "lab",
  };
}

/**
 * Words the wire writes with a capital at least nine times in ten. Newsrooms capitalise every word of a
 * headline, so one headline can't tell a name from a word; the summaries, written as sentences, can.
 */
function namesIn(stories: Story[]): Set<string> {
  const seen = new Map<string, { capital: number; total: number }>();
  for (const story of stories) {
    for (const { word, capital } of words(`${story.title} ${story.summary ?? ""}`)) {
      const count = seen.get(word) ?? { capital: 0, total: 0 };
      count.total++;
      if (capital) count.capital++;
      seen.set(word, count);
    }
  }
  const names = new Set<string>();
  for (const [word, { capital, total }] of seen) if (capital >= total * 0.9) names.add(word);
  return names;
}

/** Groups stories about the same news. Newest groups first. */
export function clusterStories(stories: Story[], sources: Map<string, Source>): Cluster[] {
  const items = stories.map((s) => prepare(s, sources.get(s.source)));

  const df = new Map<string, number>();
  const titleDf = new Map<string, number>();
  for (const item of items) {
    for (const word of item.all) df.set(word, (df.get(word) ?? 0) + 1);
    for (const word of item.title) titleDf.set(word, (titleDf.get(word) ?? 0) + 1);
  }
  const names = namesIn(stories);
  // On a full wire (about a thousand stories) "Google" or "Gemini" sit in dozens of headlines, while a
  // story's own name ("Hydrogen") sits in one per outlet covering it: about 1% of headlines or fewer.
  const rareLimit = Math.max(3, Math.round(items.length * 0.01));
  const stats: WordStats = {
    exclusive: (word) => df.get(word) === 2 && word.length >= 3,
    rare: (word) => (titleDf.get(word) ?? 0) <= rareLimit && word.length >= 3,
    name: (word) => names.has(word),
    uncommon: (word) => (titleDf.get(word) ?? 0) <= rareLimit * 3 && word.length >= 3,
  };

  const pairs: [number, number][] = [];
  const match = new Set<number>();
  const key = (i: number, j: number) => (i < j ? i * items.length + j : j * items.length + i);
  // Newest first, so the comparison can stop at the first story too old to be the same news.
  const byTime = items.map((_, i) => i).sort((i, j) => items[j].story.publishedAt - items[i].story.publishedAt || i - j);
  for (let x = 0; x < byTime.length; x++) {
    const i = byTime[x];
    for (let y = x + 1; y < byTime.length; y++) {
      const j = byTime[y];
      if (items[i].story.publishedAt - items[j].story.publishedAt > WINDOW) break;
      if (sameNews(items[i], items[j], stats)) {
        pairs.push([i, j]);
        match.add(key(i, j));
      }
    }
  }

  // Join groups only when most of their stories match each other. A plain union of every
  // matching pair chains A–B–C into one group even when A and C have nothing in common.
  const parent = items.map((_, i) => i);
  const members = items.map((_, i) => [i]);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const [i, j] of pairs) {
    const a = find(i);
    const b = find(j);
    if (a === b) continue;
    let links = 0;
    for (const x of members[a]) for (const y of members[b]) if (match.has(key(x, y))) links++;
    if (links * 2 < members[a].length * members[b].length) continue;
    parent[a] = b;
    members[b].push(...members[a]);
    members[a] = [];
  }

  const groups = new Map<number, Prepared[]>();
  items.forEach((item, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), item]);
  });

  const clusters: Cluster[] = [];
  for (const group of groups.values()) {
    // The original announcement leads when a lab published it; otherwise the first report does.
    const ordered = [...group].sort(
      (a, b) => Number(b.lab) - Number(a.lab) || a.story.publishedAt - b.story.publishedAt,
    );
    const lead = ordered[0].story;
    const rest = ordered
      .slice(1)
      .map((p) => p.story)
      .sort((a, b) => a.publishedAt - b.publishedAt);
    clusters.push(toCluster([lead, ...rest]));
  }

  return clusters.sort((a, b) => b.latest - a.latest);
}

/** A group from its stories, lead first. */
export function toCluster(stories: Story[]): Cluster {
  const lead = stories[0];
  const topics: TopicSlug[] = [];
  for (const story of stories) for (const topic of story.topics) if (!topics.includes(topic)) topics.push(topic);
  return {
    id: lead.id,
    lead,
    stories,
    sources: [...new Set(stories.map((s) => s.source))],
    latest: Math.max(...stories.map((s) => s.publishedAt)),
    topics: topics.slice(0, 3),
  };
}

/** The story most sources picked up recently, or the newest one if nothing was widely covered. */
export function leadCluster(clusters: Cluster[], now: number): Cluster | undefined {
  const recent = clusters.filter((c) => now - c.latest <= 36 * HOUR);
  const covered = [...recent].sort((a, b) => b.sources.length - a.sources.length || b.latest - a.latest)[0];
  if (covered && covered.sources.length > 1) return covered;
  return clusters.find((c) => c.lead.summary) ?? clusters[0];
}

/** Groups covered by the most sources in the last week. */
export function mostCovered(clusters: Cluster[], now: number, count = 5): Cluster[] {
  return clusters
    .filter((c) => c.sources.length > 1 && now - c.latest <= 7 * 24 * HOUR)
    .sort((a, b) => b.sources.length - a.sources.length || b.latest - a.latest)
    .slice(0, count);
}
