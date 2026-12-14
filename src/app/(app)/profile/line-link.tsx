"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { createLineCodeAction, unlinkLineAction, type LineCode } from "@/server/actions/line";
import { ConfirmAction } from "@/components/confirm-action";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";

export type LineStatus = { linkedOn: string; blocked: boolean } | null;

/** Connect or disconnect the LINE account that receives this user's approval notifications. */
export function LineLink({ status }: { status: LineStatus }) {
  const t = useTranslations("line");
  const tAll = useTranslations();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [link, setLink] = useState<(LineCode & { until: number }) | null>(null);
  const [expired, setExpired] = useState(false);
  const waiting = !status && !!link && !expired;

  // The link is completed in LINE, so look for the result until it arrives or the code runs out, with
  // one last look then: on a phone this page was hidden behind LINE while the link was made.
  useEffect(() => {
    if (!waiting || !link) return;
    const look = () => {
      if (document.visibilityState !== "visible") return;
      router.refresh();
      if (Date.now() >= link.until) setExpired(true);
    };
    const timer = setInterval(look, 4000);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [waiting, link, router]);

  function requestCode() {
    start(async () => {
      const res = await createLineCodeAction();
      if ("error" in res) {
        toast.error(tAll(res.error));
        return;
      }
      setExpired(false);
      setLink({ ...res.link, until: Date.now() + res.link.validSeconds * 1000 }); // this device's clock on both sides
    });
  }

  function unlink() {
    start(async () => {
      const res = await unlinkLineAction();
      setLink(null);
      if (res?.message) toast.success(tAll(res.message));
      router.refresh();
    });
  }

  if (status) {
    return (
      <div className="grid gap-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="grid gap-0.5">
            <span>{t("linkedOn", { date: status.linkedOn })}</span>
            {status.blocked && <span className="text-xs text-destructive">{t("blockedHint")}</span>}
          </div>
          {status.blocked ? <Badge variant="destructive">{t("blocked")}</Badge> : <Badge>{t("linked")}</Badge>}
        </div>
        <ConfirmAction
          className="w-fit" variant="outline" disabled={pending}
          label={t("unlink")} title={t("unlink")} description={t("unlinkConfirm")} confirmLabel={t("unlink")} onConfirm={unlink}
        />
      </div>
    );
  }

  return (
    <div className="grid gap-4 text-sm">
      <p className="text-muted-foreground">{t("hint")}</p>
      {link && !expired && (
        <>
          <ol className="grid gap-5 sm:grid-cols-2">
            <Step title={t("step1")} detail={link.account} qr={link.friendQr} qrAlt={t("step1Qr")} url={link.friendUrl} button={t("step1Button")} />
            <Step title={t("step2")} detail={t("step2Hint")} qr={link.sendQr} qrAlt={t("step2Qr")} url={link.sendUrl} button={t("step2Button")} />
          </ol>
          <div className="grid gap-1 rounded-lg border bg-muted/50 p-3">
            <span className="text-xs text-muted-foreground">{t("codeLabel")}</span>
            <span className="font-mono text-lg font-semibold tracking-wider select-all" translate="no">{link.code}</span>
            <span className="text-xs text-muted-foreground">{t("codeHint")}</span>
          </div>
          <p role="status" className="text-muted-foreground">{t("waiting")}</p>
        </>
      )}
      {expired && <p role="alert" className="text-destructive">{t("expired")}</p>}
      <Button type="button" variant={waiting ? "outline" : "default"} className="w-fit" disabled={pending} onClick={requestCode}>
        {pending ? tAll("common.loading") : link ? t("newCode") : t("connect")}
      </Button>
    </div>
  );
}

/** One step: a QR code to scan from a computer, a button on the phone itself, both on a tablet. */
function Step({ title, detail, qr, qrAlt, url, button }: { title: string; detail: string; qr: string; qrAlt: string; url: string; button: string }) {
  return (
    <li className="grid content-start gap-2">
      <span className="font-medium">{title}</span>
      <span className="text-xs text-muted-foreground">{detail}</span>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL made for this user */}
      <img src={qr} alt={qrAlt} width={160} height={160} className="hidden rounded-lg border bg-white p-1 sm:block" />
      <a href={url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", className: "w-fit sm:hidden pointer-coarse:inline-flex" })}>{button}</a>
    </li>
  );
}
