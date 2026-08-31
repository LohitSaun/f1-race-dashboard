"use client";

import { useState } from "react";
import { getLandmarkImageUrl } from "@/lib/landmarkImages";

export function LandmarkPhoto({
  circuitName,
  className,
  priority = false,
}: {
  circuitName: string;
  className?: string;
  /** Set for above-the-fold hero banners — lazy-loading a big image the user sees immediately just delays it for no benefit. */
  priority?: boolean;
}) {
  const url = getLandmarkImageUrl(circuitName);
  const [failed, setFailed] = useState(false);

  if (!url || failed) {
    return <div className={`bg-neutral-800 ${className ?? ""}`} />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- external Wikipedia source, not a local/optimized asset
    <img
      src={url}
      alt={`${circuitName} landmark`}
      loading={priority ? "eager" : "lazy"}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className ?? ""}`}
    />
  );
}
