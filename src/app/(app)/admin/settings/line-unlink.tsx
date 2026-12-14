"use client";

import { useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { unlinkUserLineAction } from "@/server/actions/line";
import { ConfirmAction } from "@/components/confirm-action";

/** Disconnect a user's LINE (wrong account, lost phone). */
export function LineUnlink({ userId, name }: { userId: string; name: string }) {
  const t = useTranslations();
  const [pending, start] = useTransition();
  return (
    <ConfirmAction
      variant="outline" disabled={pending}
      label={t("line.unlink")} title={t("line.unlink")} description={t("line.adminUnlinkConfirm", { name })} confirmLabel={t("line.unlink")}
      onConfirm={() => start(async () => {
        const res = await unlinkUserLineAction(userId);
        if (res?.message) toast.success(t(res.message));
      })}
    />
  );
}
