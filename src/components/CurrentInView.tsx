"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * On a phone the list of sections scrolls sideways, and the current one can start out of view. Put
 * inside the list, this scrolls it there. Only the list moves: scrollIntoView could move the page.
 */
export function CurrentInView({ current }: { current?: string }) {
  const marker = useRef<HTMLLIElement>(null);

  useLayoutEffect(() => {
    const list = marker.current?.parentElement;
    const link = list?.querySelector<HTMLElement>("[aria-current]");
    if (!list || !link) return;
    const { left, width } = link.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    list.scrollLeft += left - box.left - (box.width - width) / 2;
  }, [current]);

  return <li ref={marker} hidden />;
}
