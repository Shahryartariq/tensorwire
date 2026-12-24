import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";

vi.mock("@/lib/load", () => ({ getWire: async () => ({ now: 1, sample: false, stories: [], clusters: [], feeds: [] }) }));

afterEach(() => vi.restoreAllMocks());

describe("GET /feed.xml when no news loaded", () => {
  it("says so and is never cached, so a reader app keeps the stories it has and asks again", async () => {
    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await response.text()).not.toContain("<rss");
  });
});
