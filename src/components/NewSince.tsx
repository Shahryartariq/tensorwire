"use client";

import { useEffect, useState } from "react";

import { lastSeen, rememberSeen } from "@/lib/seen";

/**
 * Marks stories that arrived in this list since the reader's last visit to it. Remembers only the
 * time of the newest story seen, on this device. Without JavaScript or storage, nothing changes.
 */
export function NewSince({ newest, path = "/" }: { newest: number; path?: string }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let last = 0;
    try {
      last = lastSeen(window.localStorage, path);
    } catch {
      return;
    }
    if (last > 0) {
      const fresh = document.querySelectorAll<HTMLElement>(".story[data-ts]");
      let n = 0;
      fresh.forEach((row) => {
        if (Number(row.dataset.ts) > last) {
          row.classList.add("is-new");
          n++;
        }
      });
      // Reading layout-dependent state after mount is the point of this component.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCount(n);
    }
    try {
      rememberSeen(window.localStorage, path, newest);
    } catch {
      // Storage can be full or blocked; the marker is a convenience.
    }
  }, [newest, path]);

  if (count === 0) return null;
  return (
    <p className="new-since" role="status">
      <span className="new-dot" aria-hidden="true" />
      {count === 1 ? "1 new story" : `${count} new stories`} since your last visit
    </p>
  );
}
