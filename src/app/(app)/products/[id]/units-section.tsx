"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { deleteProductUnitAction, saveProductUnitAction } from "@/server/actions/products";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FormSection } from "@/components/form";
import { FormStatus, useFieldError } from "@/components/form-status";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type UnitRow = { id: string; unit: string; listPrice: string; minPrice: string; isPrimary: boolean };

function UnitForm({ productId, row, onDone }: { productId: string; row: UnitRow | null; onDone: () => void }) {
  const t = useTranslations();
  const tp = useTranslations("products");
  const [state, action, busy] = useActionState(saveProductUnitAction.bind(null, productId, row?.id ?? null), undefined);
  const err = useFieldError(state);
  useEffect(() => {
    if (state?.ok) onDone();
  }, [state, onDone]);
  const e = state?.values;
  const val = (k: "unit" | "listPrice" | "minPrice") => (e ? (e[k]?.[0] ?? "") : (row?.[k] ?? ""));

  return (
    <form action={action} className="grid gap-4">
      <Field label={tp("unit")} htmlFor="u-unit" error={err("unit")}>
        <Input id="u-unit" name="unit" defaultValue={val("unit")} required maxLength={30} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={tp("listPrice")} htmlFor="u-list" hint={tp("priceHint")} error={err("listPrice")}>
          <Input id="u-list" name="listPrice" defaultValue={val("listPrice")} required inputMode="decimal" maxLength={16} />
        </Field>
        <Field label={tp("minPrice")} htmlFor="u-min" hint={tp("minPriceHint")} error={err("minPrice")}>
          <Input id="u-min" name="minPrice" defaultValue={val("minPrice")} inputMode="decimal" maxLength={16} />
        </Field>
      </div>
      <FormStatus state={state} />
      <Button type="submit" disabled={busy}>{busy ? t("common.loading") : t("common.save")}</Button>
    </form>
  );
}

export function UnitsSection({ productId, units }: { productId: string; units: UnitRow[] }) {
  const t = useTranslations();
  const tp = useTranslations("products");
  const [editing, setEditing] = useState<UnitRow | null | undefined>(undefined); // undefined = closed, null = new
  const [deleting, startDelete] = useTransition();

  function remove(u: UnitRow) {
    if (!window.confirm(tp("deleteUnitConfirm"))) return;
    startDelete(async () => {
      const res = await deleteProductUnitAction(productId, u.id);
      if (res?.error) toast.error(t(res.error));
    });
  }

  return (
    <FormSection title={tp("unitsTitle")}>
      <p className="text-sm text-muted-foreground">{tp("unitsHint")}</p>
      <ul className="grid gap-2">
        {units.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 text-sm">
            <div className="grid gap-0.5">
              <span className="font-medium">
                {u.unit} {u.isPrimary && <Badge variant="secondary" className="ml-1">{tp("primaryUnit")}</Badge>}
              </span>
              <span className="text-muted-foreground tabular-nums">
                {tp("listPrice")} {u.listPrice}{u.minPrice ? ` · ${tp("minPrice")} ${u.minPrice}` : ""}
              </span>
            </div>
            {!u.isPrimary && (
              <div className="flex gap-1">
                <Button variant="ghost" size="icon" className="size-11 md:size-8" aria-label={tp("editUnit")} onClick={() => setEditing(u)}>
                  <PencilIcon />
                </Button>
                <Button variant="ghost" size="icon" className="size-11 md:size-8" aria-label={t("common.delete")} disabled={deleting} onClick={() => remove(u)}>
                  <Trash2Icon />
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div>
        <Button variant="outline" onClick={() => setEditing(null)}>
          <PlusIcon />
          {tp("addUnit")}
        </Button>
      </div>
      <Dialog open={editing !== undefined} onOpenChange={(open) => !open && setEditing(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? tp("editUnit") : tp("addUnit")}</DialogTitle>
          </DialogHeader>
          {editing !== undefined && (
            <UnitForm key={editing?.id ?? "new"} productId={productId} row={editing} onDone={() => setEditing(undefined)} />
          )}
        </DialogContent>
      </Dialog>
    </FormSection>
  );
}
