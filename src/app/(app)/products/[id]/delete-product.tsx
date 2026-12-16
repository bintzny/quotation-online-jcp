"use client";

import { startTransition, useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { Trash2Icon } from "lucide-react";
import { deleteProductAction } from "@/server/actions/products";
import type { FormState } from "@/server/actions/form-state";
import { Button } from "@/components/ui/button";
import { FormStatus } from "@/components/form-status";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Only for a product that was never quoted; the others can be taken off sale in the form above. */
export function DeleteProduct({ productId, code, name, active, canDelete }: {
  productId: string;
  code: string;
  name: string;
  active: boolean;
  canDelete: boolean;
}) {
  const t = useTranslations("products");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [state, dispatch, pending] = useActionState<FormState>(() => deleteProductAction(productId), undefined);

  if (!canDelete) {
    return <p className="text-sm text-muted-foreground">{t("deleteBlocked")}{active && <> {t("deleteBlockedAdvice")}</>}</p>;
  }
  return (
    <div className="grid gap-2 text-sm">
      <p className="text-muted-foreground">{t("deleteHint")}</p>
      <Button type="button" variant="destructive" className="w-full sm:w-fit" disabled={pending} onClick={() => setOpen(true)}>
        <Trash2Icon />
        {t("delete")}
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("deleteTitle")}</DialogTitle>
            <DialogDescription>{t("deleteConfirm", { code, name })}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <p className="rounded-lg bg-warning-soft p-3 text-sm text-warning-soft-foreground">{t("deleteImportWarning")}</p>
            <FormStatus state={state} />
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={pending} />}>{tc("cancel")}</DialogClose>
            <Button variant="destructive" disabled={pending} onClick={() => startTransition(() => dispatch())}>{pending ? tc("loading") : t("deleteForever")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
