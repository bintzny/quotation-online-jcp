"use client";

import { startTransition, useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { BanIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import { deleteCustomerAction, disableCustomerAction, enableCustomerAction } from "@/server/actions/customers";
import type { FormState } from "@/server/actions/form-state";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/form";
import { FormStatus, useFieldError } from "@/components/form-status";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Managers only. Delete shows up only for a customer without any history. */
export function DisableOrDelete({ customerId, name, disabled, openQuotations, canDelete, inExpress }: {
  customerId: string;
  name: string;
  disabled: boolean;
  openQuotations: number;
  canDelete: boolean;
  inExpress: boolean;
}) {
  const t = useTranslations("customers");
  const tc = useTranslations("common");
  const [open, setOpen] = useState<"disable" | "delete" | null>(null);
  const [reason, setReason] = useState("");
  const [disableState, disableDispatch, disabling] = useActionState<FormState, FormData>(async (prev, fd) => {
    const res = await disableCustomerAction(customerId, prev, fd);
    if (res?.ok) setOpen(null);
    return res;
  }, undefined);
  const [deleteState, deleteDispatch, deleting] = useActionState<FormState>(() => deleteCustomerAction(customerId), undefined);
  const err = useFieldError(disableState);
  const pending = disabling || deleting;

  function submitDisable() {
    const fd = new FormData();
    fd.set("reason", reason);
    startTransition(() => disableDispatch(fd));
  }

  return (
    <div className="grid gap-4 text-sm">
      {!disabled && (
        <div className="grid gap-2">
          <p className="text-muted-foreground">{t("disableHint")}</p>
          {openQuotations > 0 && <p>{t("disableBlocked", { count: openQuotations })}</p>}
          <Button type="button" variant="outline" className="w-full sm:w-fit" disabled={pending || openQuotations > 0} onClick={() => setOpen("disable")}>
            <BanIcon />
            {t("disable")}
          </Button>
        </div>
      )}
      {canDelete ? (
        <div className="grid gap-2">
          <p className="text-muted-foreground">{t("deleteHint")}</p>
          <Button type="button" variant="destructive" className="w-full sm:w-fit" disabled={pending} onClick={() => setOpen("delete")}>
            <Trash2Icon />
            {t("delete")}
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground">{t("deleteBlocked")}</p>
      )}

      <Dialog open={open !== null} onOpenChange={(o) => !o && !pending && setOpen(null)}>
        {open === "disable" && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("disableTitle")}</DialogTitle>
              <DialogDescription>{t("disableConfirm", { name })}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              <Field label={t("disableReason")} htmlFor="disable-reason" error={err("reason")}>
                <Textarea id="disable-reason" rows={3} maxLength={500} value={reason} placeholder={t("disableReasonPlaceholder")} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <FormStatus state={disableState} />
            </div>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" disabled={pending} />}>{tc("cancel")}</DialogClose>
              <Button disabled={pending || !reason.trim()} onClick={submitDisable}>{disabling ? tc("loading") : t("disable")}</Button>
            </DialogFooter>
          </DialogContent>
        )}
        {open === "delete" && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("deleteTitle")}</DialogTitle>
              <DialogDescription>{t("deleteConfirm", { name })}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              {inExpress && <p className="rounded-lg bg-warning-soft p-3 text-sm text-warning-soft-foreground">{t("deleteExpressWarning")}</p>}
              <FormStatus state={deleteState} />
            </div>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" disabled={pending} />}>{tc("cancel")}</DialogClose>
              <Button variant="destructive" disabled={pending} onClick={() => startTransition(() => deleteDispatch())}>{deleting ? tc("loading") : t("deleteForever")}</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

export function EnableButton({ customerId }: { customerId: string }) {
  const t = useTranslations("customers");
  const tc = useTranslations("common");
  const [state, action, pending] = useActionState<FormState>(() => enableCustomerAction(customerId), undefined);
  return (
    <form action={action} className="grid gap-2">
      <Button type="submit" variant="outline" className="w-full sm:w-fit" disabled={pending}>
        <RotateCcwIcon />
        {pending ? tc("loading") : t("enable")}
      </Button>
      <FormStatus state={state} />
    </form>
  );
}
