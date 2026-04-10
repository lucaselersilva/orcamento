import { AlertTriangle, CircleAlert, Info } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Inconsistency } from "@/lib/inconsistencies";

const severityMeta = {
  high: {
    icon: CircleAlert,
    badge: "outline" as const,
    container: "border-destructive/30 bg-destructive/5",
    text: "text-destructive",
    label: "Alta",
  },
  medium: {
    icon: AlertTriangle,
    badge: "accent" as const,
    container: "border-accent/30 bg-accent/5",
    text: "text-accent",
    label: "Media",
  },
  low: {
    icon: Info,
    badge: "secondary" as const,
    container: "border-border bg-muted/40",
    text: "text-muted-foreground",
    label: "Baixa",
  },
};

export function InconsistencyList({ issues }: { issues: Inconsistency[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Alertas de inconsistência</CardTitle>
        <CardDescription>Checklist automatico para validar a obra antes de avancar.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {issues.length === 0 ? (
          <div className="rounded-2xl border border-primary/20 bg-primary/10 p-4 text-sm text-primary">
            Nenhuma inconsistencia basica encontrada nesta obra.
          </div>
        ) : (
          issues.map((issue) => {
            const meta = severityMeta[issue.severity];
            const Icon = meta.icon;

            return (
              <div key={issue.id} className={cn("rounded-2xl border p-4", meta.container)}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <Icon className={cn("mt-0.5 h-4 w-4", meta.text)} />
                    <div>
                      <p className="font-semibold">{issue.title}</p>
                      <p className="mt-1 text-sm text-muted-foreground">{issue.description}</p>
                    </div>
                  </div>
                  <Badge variant={meta.badge}>{meta.label}</Badge>
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
