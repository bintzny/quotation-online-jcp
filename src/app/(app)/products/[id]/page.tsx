import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/server/db";
import { requireRole } from "@/server/session";
import { updateProductAction } from "@/server/actions/products";
import { productCategoryOptions } from "@/server/services/products";
import { satangToInput } from "@/server/domain/money";
import { PageHeader } from "@/components/page-header";
import { ProductForm } from "../product-form";
import { FormSection } from "@/components/form";
import { DeleteProduct } from "./delete-product";
import { UnitsSection } from "./units-section";

export default async function EditProductPage({ params }: PageProps<"/products/[id]">) {
  await requireRole(["admin"]);
  const { id } = await params;
  const t = await getTranslations();
  const [p, { categories, categoryCodes }, quotedLine] = await Promise.all([
    prisma.product.findUnique({ where: { id }, include: { units: { orderBy: [{ isPrimary: "desc" }, { unit: "asc" }] } } }),
    productCategoryOptions(),
    prisma.quotationItem.findFirst({ where: { productId: id }, select: { id: true } }),
  ]);
  if (!p) notFound();
  return (
    <div className="max-w-3xl">
      <PageHeader title={t("products.editTitle")} backHref="/products" backLabel={t("products.title")} />
      <ProductForm
        action={updateProductAction.bind(null, p.id)}
        categories={categories}
        categoryCodes={categoryCodes}
        initial={{
          code: p.code, name: p.name, nameEn: p.nameEn ?? "", categoryCode: p.categoryCode ?? "", category: p.category ?? "", unit: p.unit,
          listPrice: satangToInput(p.listPriceSatang), minPrice: satangToInput(p.minPriceSatang),
          isService: p.isService, active: p.active, description: p.description ?? "",
        }}
      />
      <div className="mt-6">
        <UnitsSection
          productId={p.id}
          units={p.units.map((u) => ({ id: u.id, unit: u.unit, listPrice: satangToInput(u.listPriceSatang), minPrice: satangToInput(u.minPriceSatang), isPrimary: u.isPrimary }))}
        />
      </div>
      <div className="mt-6">
        <FormSection title={t("products.delete")}>
          <DeleteProduct productId={p.id} code={p.code} name={p.name} active={p.active} canDelete={!quotedLine} />
        </FormSection>
      </div>
    </div>
  );
}
