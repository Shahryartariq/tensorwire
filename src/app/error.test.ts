import type { ReactElement, ReactNode } from "react";
import { expect, it, vi } from "vitest";

import ErrorPage from "./error";

function findButton(node: ReactNode): ReactElement<{ onClick: () => void }> | null {
  if (Array.isArray(node)) return node.map(findButton).find(Boolean) ?? null;
  if (!node || typeof node !== "object" || !("props" in node)) return null;
  const element = node as ReactElement<{ children?: ReactNode; onClick: () => void }>;
  return element.type === "button" ? element : findButton(element.props.children);
}

it("asks the server for the page again, not only the browser", () => {
  const retry = vi.fn();
  const reset = vi.fn();
  findButton(ErrorPage({ error: new Error("x"), retry, reset } as Parameters<typeof ErrorPage>[0]))!.props.onClick();
  // `reset` draws the same failed result once more; `retry` fetches a new one.
  expect(retry).toHaveBeenCalledOnce();
  expect(reset).not.toHaveBeenCalled();
});
