"use client";

import { useRefreshIngestion } from "@/lib/queries";

export function RefreshButton() {
  const refresh = useRefreshIngestion();

  return (
    <button
      onClick={() => refresh.mutate()}
      disabled={refresh.isPending}
      className="inline-flex items-center gap-2 rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-sm text-neutral-300 hover:bg-neutral-800 disabled:opacity-50 transition-colors"
    >
      {refresh.isPending ? "Refreshing…" : "Refresh now"}
    </button>
  );
}
