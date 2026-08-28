import type { DriverSummary } from "@/types/api";

export function DriverTag({ driver, dense = false }: { driver: DriverSummary; dense?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span
        className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
        style={{ backgroundColor: driver.teamColor ? `#${driver.teamColor}` : "#6b7280" }}
      />
      <span className={dense ? "text-sm" : ""}>
        {driver.fullName}
        {!dense && <span className="text-neutral-500"> · {driver.teamName}</span>}
      </span>
    </span>
  );
}
