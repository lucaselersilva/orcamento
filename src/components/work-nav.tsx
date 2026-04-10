import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface WorkNavProps {
  workId: string;
  workName: string;
  status: string;
  clientAgency?: string | null;
  bidNumber?: string | null;
  current: "summary" | "budget" | "documents";
}

const navItems = [
  { key: "summary", label: "Resumo", href: (workId: string) => `/works/${workId}/summary` },
  { key: "budget", label: "Orcamento", href: (workId: string) => `/works/${workId}/budget-items` },
  { key: "documents", label: "Documentos", href: (workId: string) => `/works/${workId}/documents` },
] as const;

export function WorkNav({ workId, workName, status, clientAgency, bidNumber, current }: WorkNavProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold">{workName}</h1>
            <Badge variant="secondary">{status.replaceAll("_", " ")}</Badge>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {clientAgency || "Orgao nao informado"}
            {bidNumber ? ` • ${bidNumber}` : ""}
          </p>
        </div>
        <Link href="/works" className="text-sm font-semibold text-primary">
          Voltar para obras
        </Link>
      </div>

      <div className="flex flex-wrap gap-2 rounded-2xl border bg-white/70 p-2">
        {navItems.map((item) => (
          <Link
            key={item.key}
            href={item.href(workId)}
            className={cn(
              "inline-flex h-10 items-center rounded-xl px-4 text-sm font-semibold transition-colors",
              current === item.key
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {item.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
