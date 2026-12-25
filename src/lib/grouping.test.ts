import { describe, expect, it } from "vitest";

import { clusterStories } from "./cluster";
import fixture from "./fixtures/wire-2026-12-24.json";
import { SOURCES } from "./sources";
import { hashId } from "./text";
import type { Story } from "./types";

const SOURCE_MAP = new Map(SOURCES.map((s) => [s.slug, s]));

/** Every story on the live wire on 24 Dec 2026, when about half the groups joined unrelated stories. */
const stories: Story[] = (fixture.stories as [string, number, string, string][]).map(([source, minutes, title, summary], i) => ({
  id: hashId(`${i}:${title}`),
  source,
  title,
  url: `https://example.com/${i}`,
  publishedAt: minutes * 60_000,
  ...(summary ? { summary } : {}),
  topics: [],
}));
const clusters = clusterStories(stories, SOURCE_MAP);

const groupOf = (source: string, title: string) => {
  const found = clusters.find((c) => c.stories.some((s) => s.source === source && s.title.startsWith(title)));
  if (!found) throw new Error(`${source}: "${title}" isn't in the fixture`);
  return found;
};
type Ref = [source: string, title: string];

describe("grouping on a real wire", () => {
  it.each<[string, Ref, Ref]>([
    ["asking", ["futurism", "OpenAI’s Lenders Are Asking Tough Questions"], ["techcrunch", "AI agents are asking questions"]],
    ["a man", ["ars-technica", "ChatGPT helped a man fight Airbnb"], ["futurism", "Grok Pulled a Man Into Gambling"]],
    ["see a video", ["futurism", "You’ll Get a Weird Churning"], ["mit-technology-review", "Federal surveillance video"]],
    ["raises, labs", ["siliconangle", "Desert Ant Labs raises"], ["unite-ai", "BionIT Labs Raises"]],
    ["laptops and phones", ["hugging-face", "Up to 4.5x faster LFM3"], ["siliconangle", "Desert Ant Labs raises"]],
    ["vibe coders", ["futurism", "Gaming Industry Disturbed"], ["ars-technica", "Vibe coders take on Strava"]],
    ["try the app", ["google-ai", "Try the new Google Finance app"], ["zdnet", "Claude’s new ‘quick write’"]],
    ["a year in review", ["google-ai", "Google’s 2026 year in review"], ["cloudflare-ai", "A year in milliseconds"]],
    ["production, 2026", ["databricks", "Production ML for the agentic era"], ["analytics-india", "What Indian Enterprises Actually"]],
    ["the month", ["google-cloud-ai", "What’s new in AI infrastructure"], ["unite-ai", "Eclypsium December InfraTrust"]],
    ["human, age", ["openai", "Preserving human understanding"], ["infoq", "Human Advantages of Technology Teams"]],
    ["the publisher's own name", ["hugging-face", "Hugging Face Memo Series"], ["interconnects", "Can you trust Hugging Face"]],
  ])("keeps stories apart that share only ordinary words: %s", (_, a, b) => {
    expect(groupOf(...a)).not.toBe(groupOf(...b));
  });

  it.each<[string, Ref[]]>([
    ["Altman's agency", [["unite-ai", "Sam Altman Proposes"], ["techcrunch", "Sam Altman proposes"], ["siliconangle", "OpenAI CEO Sam Altman"], ["analytics-india", "Sam Altman Proposes"]]],
    ["Opus 5.6", [["aws-machine-learning", "Introducing Claude Opus 5.6"], ["zdnet", "Anthropic launches Opus 5.6"], ["siliconangle", "Anthropic ships Claude Opus 5.6"]]],
    ["Terra Security", [["unite-ai", "Palo Alto Networks"], ["techcrunch", "Palo Alto Networks"]]],
    ["Laser Blue", [["siliconangle", "Fortytwo launches"], ["unite-ai", "Fortytwo Launches"]]],
    ["the Friend pendant", [["techcrunch", "Friend’s AI pendant"], ["the-verge", "Friend’s AI pendant"]]],
    ["GPT-Ada", [["techcrunch", "OpenAI wants partners for GPT-Ada"], ["siliconangle", "OpenAI’s latest GPT-Ada"]]],
    ["safety cases", [["openai", "An update on OpenAI’s approach to safety cases"], ["siliconangle", "OpenAI makes safety cases"]]],
    ["Lyria 4", [["google-deepmind", "Lyria 4"], ["ars-technica", "Google announces Lyria 4"]]],
    ["a post published on two blogs", [["ibm-research", "Granite Switch 4.1.2"], ["hugging-face", "Granite Switch 4.1.2"]]],
  ])("still joins reports of the same news: %s", (_, refs) => {
    const [first, ...rest] = refs.map((ref) => groupOf(...ref));
    for (const other of rest) expect(other).toBe(first);
  });

  it("gives the same groups whatever order the stories come in", () => {
    const ids = (list: typeof clusters) => list.map((c) => c.stories.map((s) => s.id).sort().join()).sort();
    expect(ids(clusterStories([...stories].reverse(), SOURCE_MAP))).toEqual(ids(clusters));
  });
});
