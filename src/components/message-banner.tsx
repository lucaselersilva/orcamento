import Link from "next/link";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface MessageBannerProps {
  type: "success" | "error";
  message?: string;
  dismissHref?: string;
}

export function MessageBanner({ type, message, dismissHref }: MessageBannerProps) {
  if (!message) return null;

  const Icon = type === "success" ? CheckCircle2 : AlertCircle;

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm",
        type === "success"
          ? "border-primary/20 bg-primary/10 text-primary"
          : "border-destructive/20 bg-destructive/10 text-destructive",
      )}
    >
      <Icon className="h-4 w-4" />
      <span className="flex-1">{message}</span>
      {dismissHref ? (
        <Link
          href={dismissHref}
          className="inline-flex h-8 items-center rounded-xl border border-current/20 px-3 text-xs font-medium"
        >
          OK
        </Link>
      ) : null}
    </div>
  );
}
