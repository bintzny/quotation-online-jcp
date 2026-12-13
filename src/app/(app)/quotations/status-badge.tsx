import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { QuotationStatus } from "@/server/domain/quotations";

/** Coloured dot + plain text; the text label always carries the meaning (not colour alone). */
const STYLE: Record<QuotationStatus, { badge: string; dot: string }> = {
  DRAFT: { badge: "text-foreground", dot: "border border-muted-foreground" },
  PENDING_APPROVAL: { badge: "text-warning-soft-foreground", dot: "bg-warning" },
  APPROVED: { badge: "text-success-soft-foreground", dot: "border border-success" },
  REJECTED: { badge: "text-danger-soft-foreground", dot: "bg-destructive" },
  SENT: { badge: "text-info-soft-foreground", dot: "bg-info" },
  WON: { badge: "font-semibold text-success-soft-foreground", dot: "bg-success" },
  LOST: { badge: "text-muted-foreground", dot: "bg-muted-foreground/50" },
  EXPIRED: { badge: "text-muted-foreground", dot: "bg-muted-foreground/50" },
  CANCELLED: { badge: "text-muted-foreground line-through", dot: "bg-muted-foreground/50" },
};

export async function StatusBadge({ status }: { status: QuotationStatus }) {
  const t = await getTranslations("quotations.status");
  const s = STYLE[status];
  return (
    <Badge variant="outline" className={cn("gap-2 border-0 px-0 text-[13px]", s.badge)}>
      <span aria-hidden className={cn("size-[7px] shrink-0 rounded-full", s.dot)} />
      {t(status)}
    </Badge>
  );
}
