import Link from "next/link";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { mailEnabled } from "@/server/mail";
import { ForgotPasswordForm } from "./forgot-password-form";

export default async function ForgotPasswordPage() {
  await connection(); // whether email is on is read at request time, not at build
  if (mailEnabled()) return <ForgotPasswordForm />;
  const t = await getTranslations("auth");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("forgotTitle")}</CardTitle>
        <CardDescription>{t("forgotNoEmail")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Link href="/login" className="text-center text-sm text-muted-foreground hover:underline">
          {t("backToLogin")}
        </Link>
      </CardContent>
    </Card>
  );
}
