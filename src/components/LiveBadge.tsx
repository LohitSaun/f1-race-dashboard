export function LiveBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-2.5 py-1 text-xs font-semibold text-red-400">
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-red-500" />
      </span>
      LIVE
    </span>
  );
}

export function StatusBadge({ status }: { status: "SCHEDULED" | "LIVE" | "COMPLETED" }) {
  if (status === "LIVE") return <LiveBadge />;
  if (status === "COMPLETED") {
    return (
      <span className="inline-flex items-center rounded-full bg-neutral-800 px-2.5 py-1 text-xs font-medium text-neutral-400">
        Completed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-neutral-800 px-2.5 py-1 text-xs font-medium text-neutral-500">
      Scheduled
    </span>
  );
}
