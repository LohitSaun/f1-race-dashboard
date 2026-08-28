import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import type {
  LapRow,
  LiveStatus,
  RaceWeekend,
  SessionDetail,
  Stint,
  TelemetryTrace,
  TrackEvolutionPoint,
} from "@/types/api";

export function useWeekends() {
  return useQuery({
    queryKey: ["weekends"],
    queryFn: () => apiFetch<RaceWeekend[]>("/api/weekends"),
  });
}

export function useWeekend(id: string | undefined) {
  return useQuery({
    queryKey: ["weekend", id],
    queryFn: () => apiFetch<RaceWeekend>(`/api/weekends/${id}`),
    enabled: !!id,
  });
}

export function useTrackEvolution(weekendId: string | undefined) {
  return useQuery({
    queryKey: ["track-evolution", weekendId],
    queryFn: () => apiFetch<TrackEvolutionPoint[]>(`/api/weekends/${weekendId}/track-evolution`),
    enabled: !!weekendId,
  });
}

export function useSession(id: string | undefined) {
  return useQuery({
    queryKey: ["session", id],
    queryFn: () => apiFetch<SessionDetail>(`/api/sessions/${id}`),
    enabled: !!id,
  });
}

export function useLaps(
  sessionId: string | undefined,
  filters: { driverId?: string; lapMin?: number; lapMax?: number } = {}
) {
  const search = new URLSearchParams();
  if (filters.driverId) search.set("driverId", filters.driverId);
  if (filters.lapMin != null) search.set("lapMin", String(filters.lapMin));
  if (filters.lapMax != null) search.set("lapMax", String(filters.lapMax));
  const query = search.toString();

  return useQuery({
    queryKey: ["laps", sessionId, filters],
    queryFn: () => apiFetch<LapRow[]>(`/api/sessions/${sessionId}/laps${query ? `?${query}` : ""}`),
    enabled: !!sessionId,
  });
}

export function useStints(sessionId: string | undefined) {
  return useQuery({
    queryKey: ["stints", sessionId],
    queryFn: () => apiFetch<Stint[]>(`/api/sessions/${sessionId}/stints`),
    enabled: !!sessionId,
  });
}

export function useTelemetry(
  sessionId: string | undefined,
  driverIds: string[],
  lap: number | undefined
) {
  return useQuery({
    queryKey: ["telemetry", sessionId, driverIds, lap],
    queryFn: () =>
      apiFetch<TelemetryTrace[]>(
        `/api/sessions/${sessionId}/telemetry?driverIds=${driverIds.join(",")}&lap=${lap}`
      ),
    enabled: !!sessionId && driverIds.length > 0 && !!lap,
  });
}

/** Polls for a live session so the UI can show a "LIVE" badge and deep-link into it. */
export function useLiveStatus() {
  return useQuery({
    queryKey: ["live"],
    queryFn: () => apiFetch<LiveStatus>("/api/live"),
    refetchInterval: 30_000,
  });
}

/** "Refresh now" button — triggers the same ingestion the external cron would. */
export function useRefreshIngestion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/ingest/refresh", { method: "POST" });
      if (!res.ok) throw new Error(`Refresh failed: ${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
    },
  });
}
