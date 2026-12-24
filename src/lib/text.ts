import { decodeHTML } from "entities";

/** Replaces every tag with a space. Written out because /<[^>]*>/ takes minutes on a long run of "<". */
function dropTags(text: string): string {
  let out = "";
  let from = 0;
  for (;;) {
    const open = text.indexOf("<", from);
    const close = open < 0 ? -1 : text.indexOf(">", open);
    if (close < 0) return out + text.slice(from);
    out += `${text.slice(from, open)} `;
    from = close + 1;
  }
}

/** Replaces scripts and styles, with what's inside them, with a space. One that never closes stays as text. */
function dropCode(text: string): string {
  let out = "";
  let from = 0;
  const open = /<(script|style)\b/gi;
  const closing = { script: /<\/script\s{0,9}>/gi, style: /<\/style\s{0,9}>/gi };
  for (let start = open.exec(text); start; start = open.exec(text)) {
    const close = closing[start[1].toLowerCase() as keyof typeof closing];
    close.lastIndex = open.lastIndex;
    if (!close.test(text)) break;
    out += `${text.slice(from, start.index)} `;
    from = open.lastIndex = close.lastIndex;
  }
  return out + text.slice(from);
}

function hasTag(text: string): boolean {
  const start = text.search(/<\/?[a-z]/i);
  return start >= 0 && text.indexOf(">", start) >= 0;
}

/**
 * Feed text as plain text: tags removed, entities decoded, whitespace collapsed.
 * Handles the common double encoding where a description holds escaped HTML.
 * The result is rendered as text by React, never as HTML.
 */
export function plainText(input: string): string {
  if (!input) return "";
  let text = decodeHTML(dropTags(dropCode(input).replace(/<!\[CDATA\[|\]\]>/g, "")));
  if (hasTag(text)) text = decodeHTML(dropTags(text));
  return text
    .replace(/[\u0000-\u001f\u007f​﻿]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Shortens text at a word boundary and adds an ellipsis. */
export function excerpt(text: string, max = 220): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  const base = space > max * 0.6 ? cut.slice(0, space) : cut;
  return `${base.replace(/[\s,;:.\-–—(]+$/u, "")}…`;
}

const TRACKING = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref$|ref_src$|cmpid$)/i;

/** An absolute http(s) URL without tracking parameters or fragment, or null. */
export function safeUrl(raw: string | undefined, base?: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim(), base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
    return url.toString();
  } catch {
    return null;
  }
}

/** The same article reached through slightly different URLs gets the same key. */
export function urlKey(url: string): string {
  const u = new URL(url);
  const path = u.pathname.replace(/\/+$/, "") || "/";
  return `${u.hostname.replace(/^www\./, "")}${path}${u.search}`.toLowerCase();
}

/** A short, stable id (FNV-1a, base 36). */
export function hashId(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

const STOPWORDS = new Set(
  (
    "a an the and or but nor for of to in on at by with from into onto over under about after before " +
    "as is are was were be been being has have had do does did will would can could should may might must " +
    "it its this that these those their them they we our you your he she his her i me my not no yes so than " +
    "then too very just also only new more most all any each every some such how what when where which who why " +
    "says said say now get gets got make makes made use uses using used way ways like via up out off one two " +
    "first last year years day days week weeks month time here there s t vs ai artificial intelligence " +
    // Dates are always capitalised, so they would pass for names.
    "january february march april june july august september october november december " +
    "monday tuesday wednesday thursday friday saturday sunday"
  ).split(" "),
);

/** One word of a headline or summary, ready for matching, and whether it was written with a capital. */
export interface Word {
  word: string;
  capital: boolean;
}

/** Lower-case words without punctuation, stop words or plural endings, for matching headlines. */
export function words(text: string): Word[] {
  const found =
    text
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/['’]s\b/gi, "")
      .match(/[a-z0-9]+(?:[.-][a-z0-9]+)*/gi) ?? [];
  return found.flatMap((raw) => {
    const lower = raw.toLowerCase();
    const word = lower.length > 4 && lower.endsWith("s") && !lower.endsWith("ss") ? lower.slice(0, -1) : lower;
    return word.length > 2 && !STOPWORDS.has(word) ? [{ word, capital: raw !== lower }] : [];
  });
}

export function tokens(text: string): string[] {
  return words(text).map(({ word }) => word);
}
