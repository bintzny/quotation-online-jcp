import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";

export function PageHeader({
  title,
  description,
  backHref,
  backLabel,
  actions,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  actions?: React.ReactNode;
}) {
  return (
    // Pages laid out as a grid already add their own gap below the header
    <div className="mb-8 grid gap-3 [.grid>&]:mb-2">
      {backHref && (
        <Link
          href={backHref}
          className="-ml-1 flex w-fit items-center gap-1.5 rounded-md px-1 py-0.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeftIcon className="size-4" />
          {backLabel}
        </Link>
      )}
      <div className="rule-double flex flex-wrap items-end justify-between gap-x-4 gap-y-3 pb-4">
        <div className="grid min-w-0 gap-1">
          <h1 className="text-2xl leading-normal font-semibold text-primary sm:text-[1.65rem]">{title}</h1>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
