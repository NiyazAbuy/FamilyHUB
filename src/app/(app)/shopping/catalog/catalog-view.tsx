"use client";

import { Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useId, useState, type FormEvent } from "react";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, errorReasonOf } from "@/lib/api/client";
import type { UnitCode } from "@/lib/shopping";
import type { CategoryDto, ProductDto } from "@/server/services/catalog.service";

import {
  ErrorText,
  selectClass,
  UnitSelect,
  useErrorMessage,
  useQuantityFormatter,
} from "../shopping-shared";

type Editing =
  | { kind: "category"; id: string; name: string }
  | {
      kind: "product";
      id: string;
      name: string;
      categoryId: string | null;
      defaultUnit: UnitCode | null;
    };

type Deleting = { kind: "category" | "product"; id: string; name: string };

export function CatalogView({
  familyId,
  initialCategories,
  initialProducts,
}: {
  familyId: string;
  initialCategories: CategoryDto[];
  initialProducts: ProductDto[];
}) {
  const t = useTranslations("Shopping.catalog");
  const tShopping = useTranslations("Shopping");
  const tCommon = useTranslations("Common");
  const errorMessage = useErrorMessage();
  const formatQuantity = useQuantityFormatter();
  const ids = useId();

  const [categories, setCategories] = useState(initialCategories);
  const [products, setProducts] = useState(initialProducts);
  const [categoryName, setCategoryName] = useState("");
  const [productName, setProductName] = useState("");
  const [productCategory, setProductCategory] = useState<string | null>(null);
  const [productUnit, setProductUnit] = useState<UnitCode | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ scope: string; message: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [nextCategories, nextProducts] = await Promise.all([
        apiRequest<CategoryDto[]>(`/families/${familyId}/product-categories`),
        apiRequest<ProductDto[]>(`/families/${familyId}/products`),
      ]);
      setCategories(nextCategories);
      setProducts(nextProducts);
    } catch (err) {
      setError({ scope: "page", message: errorMessage(errorCodeOf(err), null) });
    }
  }, [familyId, errorMessage]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "product" || event.entity === "product_category") void refresh();
    },
    onReconnect: () => void refresh(),
  });

  async function run(scope: string, action: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await action();
      await refresh();
    } catch (err) {
      setError({ scope, message: errorMessage(errorCodeOf(err), errorReasonOf(err)) });
    } finally {
      setPending(false);
    }
  }

  function addCategory(event: FormEvent) {
    event.preventDefault();
    const name = categoryName.trim();
    if (!name) {
      setError({ scope: "category", message: t("nameRequired") });
      return;
    }
    void run("category", async () => {
      await apiRequest(`/families/${familyId}/product-categories`, {
        method: "POST",
        body: { name },
      });
      setCategoryName("");
    });
  }

  function addProduct(event: FormEvent) {
    event.preventDefault();
    const name = productName.trim();
    if (!name) {
      setError({ scope: "product", message: t("nameRequired") });
      return;
    }
    void run("product", async () => {
      await apiRequest(`/families/${familyId}/products`, {
        method: "POST",
        body: { name, categoryId: productCategory, defaultUnit: productUnit },
      });
      setProductName("");
    });
  }

  function saveEditing(event: FormEvent) {
    event.preventDefault();
    if (!editing || !editing.name.trim()) return;
    void run("edit", async () => {
      if (editing.kind === "category") {
        await apiRequest(`/product-categories/${editing.id}`, {
          method: "PATCH",
          body: { name: editing.name.trim() },
        });
      } else {
        await apiRequest(`/products/${editing.id}`, {
          method: "PATCH",
          body: {
            name: editing.name.trim(),
            categoryId: editing.categoryId,
            defaultUnit: editing.defaultUnit,
          },
        });
      }
      setEditing(null);
    });
  }

  function confirmDelete() {
    if (!deleting) return;
    const path =
      deleting.kind === "category"
        ? `/product-categories/${deleting.id}`
        : `/products/${deleting.id}`;
    void run("page", async () => {
      await apiRequest(path, { method: "DELETE" });
      setDeleting(null);
    });
  }

  const categoryName_ = (id: string | null) =>
    categories.find((category) => category.id === id)?.name ?? tCommon("noCategory");

  return (
    <>
      <ErrorText message={error?.scope === "page" ? error.message : null} />

      <section aria-labelledby={`${ids}-categories`} className="flex flex-col gap-3">
        <h2 id={`${ids}-categories`} className="text-lg font-semibold">
          {t("categoriesTitle")}
        </h2>
        <form onSubmit={addCategory} noValidate className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-category-name`}>{t("newCategoryLabel")}</Label>
          <div className="flex gap-2">
            <Input
              id={`${ids}-category-name`}
              value={categoryName}
              maxLength={60}
              placeholder={t("newCategoryPlaceholder")}
              onChange={(event) => setCategoryName(event.target.value)}
              className="h-11 flex-1 text-base md:text-sm"
            />
            <Button type="submit" className="h-11 gap-2 px-4" disabled={pending}>
              <Plus aria-hidden />
              {t("add")}
            </Button>
          </div>
          <ErrorText message={error?.scope === "category" ? error.message : null} />
        </form>
        {categories.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("categoriesEmpty")}</p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {categories.map((category) => (
              <li key={category.id} className="flex items-center gap-2 py-1 pr-1 pl-4">
                <Tag aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-medium">{category.name}</span>
                <IconButton
                  label={`${tCommon("rename")}: ${category.name}`}
                  icon={Pencil}
                  onClick={() =>
                    setEditing({ kind: "category", id: category.id, name: category.name })
                  }
                />
                <IconButton
                  label={`${tCommon("delete")}: ${category.name}`}
                  icon={Trash2}
                  onClick={() =>
                    setDeleting({ kind: "category", id: category.id, name: category.name })
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby={`${ids}-products`} className="flex flex-col gap-3">
        <h2 id={`${ids}-products`} className="text-lg font-semibold">
          {t("productsTitle")}
        </h2>
        <form onSubmit={addProduct} noValidate className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-product-name`}>{t("newProductLabel")}</Label>
          <Input
            id={`${ids}-product-name`}
            value={productName}
            maxLength={200}
            placeholder={t("newProductPlaceholder")}
            onChange={(event) => setProductName(event.target.value)}
            className="h-11 text-base md:text-sm"
          />
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex min-w-40 flex-1 flex-col gap-1.5">
              <Label htmlFor={`${ids}-product-category`}>{tShopping("item.categoryLabel")}</Label>
              <select
                id={`${ids}-product-category`}
                value={productCategory ?? ""}
                onChange={(event) => setProductCategory(event.target.value || null)}
                className={selectClass}
              >
                <option value="">{tCommon("noCategory")}</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex w-28 flex-col gap-1.5">
              <Label htmlFor={`${ids}-product-unit`}>{tShopping("item.unitLabel")}</Label>
              <UnitSelect
                id={`${ids}-product-unit`}
                value={productUnit}
                onChange={setProductUnit}
              />
            </div>
            <Button type="submit" className="h-11 gap-2 px-4" disabled={pending}>
              <Plus aria-hidden />
              {t("add")}
            </Button>
          </div>
          <ErrorText message={error?.scope === "product" ? error.message : null} />
        </form>
        {products.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("productsEmpty")}</p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {products.map((product) => (
              <li key={product.id} className="flex items-center gap-2 py-1 pr-1 pl-4">
                <span className="flex min-w-0 flex-1 flex-col py-1">
                  <span className="truncate font-medium">{product.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {categoryName_(product.categoryId)}
                    {product.defaultUnit && ` · ${formatQuantity("1", product.defaultUnit)}`}
                  </span>
                </span>
                <IconButton
                  label={`${tCommon("edit")}: ${product.name}`}
                  icon={Pencil}
                  onClick={() =>
                    setEditing({
                      kind: "product",
                      id: product.id,
                      name: product.name,
                      categoryId: product.categoryId,
                      defaultUnit: product.defaultUnit,
                    })
                  }
                />
                <IconButton
                  label={`${tCommon("delete")}: ${product.name}`}
                  icon={Trash2}
                  onClick={() =>
                    setDeleting({ kind: "product", id: product.id, name: product.name })
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <Sheet
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        title={editing?.kind === "product" ? t("productTitle") : tCommon("rename")}
        closeLabel={tCommon("close")}
      >
        {editing && (
          <form onSubmit={saveEditing} noValidate className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-edit-name`}>{tShopping("item.nameLabel")}</Label>
              <Input
                id={`${ids}-edit-name`}
                value={editing.name}
                maxLength={editing.kind === "category" ? 60 : 200}
                onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                className="h-11 text-base md:text-sm"
              />
            </div>
            {editing.kind === "product" && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${ids}-edit-category`}>{tShopping("item.categoryLabel")}</Label>
                  <select
                    id={`${ids}-edit-category`}
                    value={editing.categoryId ?? ""}
                    onChange={(event) =>
                      setEditing({ ...editing, categoryId: event.target.value || null })
                    }
                    className={selectClass}
                  >
                    <option value="">{tCommon("noCategory")}</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${ids}-edit-unit`}>{t("defaultUnitLabel")}</Label>
                  <UnitSelect
                    id={`${ids}-edit-unit`}
                    value={editing.defaultUnit}
                    onChange={(defaultUnit) => setEditing({ ...editing, defaultUnit })}
                  />
                </div>
              </>
            )}
            <ErrorText message={error?.scope === "edit" ? error.message : null} />
            <Button type="submit" className="h-11 px-4" disabled={pending || !editing.name.trim()}>
              {pending ? tCommon("saving") : tCommon("save")}
            </Button>
          </form>
        )}
      </Sheet>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={
          deleting?.kind === "category"
            ? t("deleteCategoryTitle", { name: deleting.name })
            : t("deleteProductTitle", { name: deleting?.name ?? "" })
        }
        description={
          deleting?.kind === "category"
            ? t("deleteCategoryDescription")
            : t("deleteProductDescription")
        }
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={confirmDelete}
      />
    </>
  );
}

function IconButton({
  label,
  icon: Icon,
  onClick,
}: {
  label: string;
  icon: typeof Pencil;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Icon aria-hidden className="size-4" />
    </button>
  );
}
