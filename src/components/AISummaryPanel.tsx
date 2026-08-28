"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";

type KeyInsight = { title: string; description: string; category: string };

export function AISummaryPanel({
  sessionId,
  aiSummary,
  sessionStatus,
}: {
  sessionId: string;
  aiSummary: { summary: string; keyInsights: unknown; generatedAt: string } | null;
  sessionStatus: "SCHEDULED" | "LIVE" | "COMPLETED";
}) {
  const queryClient = useQueryClient();

  const generate = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/sessions/${sessionId}/summarize`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? `Summary generation failed: ${res.status}`);
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
    },
  });

  const insights = Array.isArray(aiSummary?.keyInsights)
    ? (aiSummary.keyInsights as KeyInsight[])
    : [];

  if (!aiSummary) {
    return (
      <div className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-4">
        <p className="text-sm text-neutral-500">
          {sessionStatus === "COMPLETED"
            ? "No AI summary generated yet."
            : "AI summary is generated automatically once the session completes."}
        </p>
        {sessionStatus === "COMPLETED" && (
          <button
            onClick={() => generate.mutate()}
            disabled={generate.isPending}
            className="mt-3 rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-sm text-neutral-300 hover:bg-neutral-800 disabled:opacity-50"
          >
            {generate.isPending ? "Generating…" : "Generate AI summary"}
          </button>
        )}
        {generate.isError && (
          <p className="mt-2 text-sm text-red-400">
            {generate.error instanceof Error ? generate.error.message : "Failed to generate summary."}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-neutral-500">
          Generated {new Date(aiSummary.generatedAt).toLocaleString()}
        </p>
        <button
          onClick={() => generate.mutate()}
          disabled={generate.isPending}
          className="text-xs text-neutral-500 hover:text-neutral-300 disabled:opacity-50"
        >
          {generate.isPending ? "Regenerating…" : "Regenerate"}
        </button>
      </div>

      <div className="mt-3 space-y-3 text-sm leading-relaxed text-neutral-300">
        {aiSummary.summary.split("\n\n").map((para, i) => (
          <p key={i}>{para}</p>
        ))}
      </div>

      {insights.length > 0 && (
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          {insights.map((insight, i) => (
            <div key={i} className="rounded-md border border-neutral-800 bg-neutral-950/50 p-3">
              <p className="text-sm font-medium text-neutral-200">{insight.title}</p>
              <p className="mt-1 text-xs text-neutral-500">{insight.description}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
