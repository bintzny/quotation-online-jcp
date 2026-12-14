import { getFormatter, getTranslations } from "next-intl/server";
import { prisma } from "@/server/db";
import { hasAnyRole, parseRoles } from "@/server/domain/roles";
import { botInfo, quotaUsage } from "@/server/line";
import { Badge } from "@/components/ui/badge";
import { LineUnlink } from "./line-unlink";

/** LINE notifications at a glance: the account, messages used this month, and who has linked LINE. */
export async function LineStatus() {
  const t = await getTranslations();
  const format = await getFormatter();
  const [bot, quota, users] = await Promise.all([
    botInfo().catch(() => null),
    quotaUsage().catch(() => null),
    prisma.user.findMany({
      where: { OR: [{ banned: false }, { banned: null }] },
      select: { id: true, name: true, role: true, lineLink: { select: { blockedAt: true } } },
      orderBy: { name: "asc" },
    }),
  ]);
  const receivers = users.filter((u) => u.lineLink || hasAnyRole(u.role, ["sales", "executive"]));
  const webhook = `${(process.env.APP_URL ?? "").replace(/\/$/, "")}/api/line/webhook`;
  return (
    <div className="grid gap-4 text-sm">
      {bot && quota ? (
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-foreground">{t("line.account")}</dt>
          <dd>{bot.displayName} ({bot.basicId})</dd>
          <dt className="text-muted-foreground">{t("line.quota")}</dt>
          <dd className={quota.limit !== null && quota.used >= quota.limit ? "text-destructive" : undefined}>
            {quota.limit === null
              ? t("line.quotaUsed", { used: format.number(quota.used) })
              : t("line.quotaUsedOf", { used: format.number(quota.used), limit: format.number(quota.limit) })}
          </dd>
        </dl>
      ) : (
        <p role="alert" className="text-destructive">{t("line.statusFailed")}</p>
      )}
      <div className="grid gap-1">
        <span className="text-muted-foreground">{t("line.webhookUrl")}</span>
        <code className="rounded-lg border bg-muted/50 px-2 py-1 text-xs break-all select-all">{webhook}</code>
      </div>
      <div className="grid gap-2">
        <span className="text-muted-foreground">{t("line.receivers")}</span>
        <ul className="divide-y rounded-lg border">
          {receivers.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span>
                {u.name}{" "}
                <span className="text-xs text-muted-foreground">{parseRoles(u.role).map((r) => t(`roles.${r}`)).join(", ")}</span>
              </span>
              <span className="flex items-center gap-2">
                {!u.lineLink ? (
                  <Badge variant="outline">{t("line.notLinked")}</Badge>
                ) : u.lineLink.blockedAt ? (
                  <Badge variant="destructive">{t("line.blocked")}</Badge>
                ) : (
                  <Badge variant="secondary">{t("line.linked")}</Badge>
                )}
                {u.lineLink && <LineUnlink userId={u.id} name={u.name} />}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
