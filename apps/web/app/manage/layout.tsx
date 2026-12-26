import type { ReactNode } from "react";

/** Customer-facing pages keep their original colors; only the staff app gets the new look. */
export default function Layout({ children }: { children: ReactNode }) {
  return <div className="legacy-theme min-h-dvh bg-paper">{children}</div>;
}
