"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function ReferencesAutoRefresh({ shouldRefresh }: { shouldRefresh: boolean }) {
  const router = useRouter();

  useEffect(() => {
    if (!shouldRefresh) return;

    const interval = window.setInterval(() => {
      router.refresh();
    }, 4000);

    return () => window.clearInterval(interval);
  }, [router, shouldRefresh]);

  return null;
}
