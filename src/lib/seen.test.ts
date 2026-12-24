import { beforeEach, describe, expect, it } from "vitest";

import { lastSeen, rememberSeen } from "./seen";

const HOME = "tensorwire:seen";

/** The parts of localStorage the marker uses. */
class Memory {
  items = new Map<string, string>();
  getItem = (key: string) => this.items.get(key) ?? null;
  setItem = (key: string, value: string) => void this.items.set(key, value);
}

let storage: Memory;
beforeEach(() => {
  storage = new Memory();
});

describe("what the reader has seen", () => {
  it("is nothing on the first visit, so nothing is marked new", () => {
    expect(lastSeen(storage, "/")).toBe(0);
  });

  it("doesn't count the front page's stories as seen after a look at one topic", () => {
    rememberSeen(storage, "/", 1000);
    rememberSeen(storage, "/topic/models", 5000);
    expect(lastSeen(storage, "/")).toBe(1000);
    expect(lastSeen(storage, "/topic/models")).toBe(5000);
    expect(lastSeen(storage, "/topic/policy")).toBe(1000);
  });

  it("counts a section's stories as seen after a later look at the front page, which lists them all", () => {
    rememberSeen(storage, "/topic/models", 1000);
    rememberSeen(storage, "/", 5000);
    expect(lastSeen(storage, "/topic/models")).toBe(5000);
  });

  it("only moves forward", () => {
    rememberSeen(storage, "/", 5000);
    rememberSeen(storage, "/", 1000);
    rememberSeen(storage, "/", 0);
    expect(lastSeen(storage, "/")).toBe(5000);
  });

  it.each(["not a number", "NaN", "Infinity", "-5", ""])("recovers from a stored value that makes no sense: %j", (value) => {
    storage.setItem(HOME, value);
    expect(lastSeen(storage, "/")).toBe(0);
    rememberSeen(storage, "/", 1000);
    expect(lastSeen(storage, "/")).toBe(1000);
  });

  it("keeps what earlier versions of the site stored", () => {
    storage.setItem(HOME, "1766000000000");
    expect(lastSeen(storage, "/")).toBe(1766000000000);
    expect(lastSeen(storage, "/labs")).toBe(1766000000000);
  });
});
