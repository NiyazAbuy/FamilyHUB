"use client";

import { LayoutTemplate, ListChecks, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useId, useState, type FormEvent } from "react";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, errorReasonOf } from "@/lib/api/client";
import type { TemplateItemDto, TemplateSummaryDto } from "@/server/services/templates.service";

import { ErrorText, useErrorMessage, useQuantityFormatter } from "../shopping-shared";

type TemplateDetail = { id: string; name: string; items: TemplateItemDto[] };

export function TemplatesView({
  familyId,
  initialTemplates,
}: {
  familyId: string;
  initialTemplates: TemplateSummaryDto[];
}) {
  const t = useTranslations("Shopping.templates");
  const tCommon = useTranslations("Common");
  const errorMessage = useErrorMessage();
  const formatQuantity = useQuantityFormatter();
  const ids = useId();

  const [templates, setTemplates] = useState(initialTemplates);
  const [viewing, setViewing] = useState<TemplateDetail | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<TemplateSummaryDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setTemplates(
        await apiRequest<TemplateSummaryDto[]>(`/families/${familyId}/shopping-templates`),
      );
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), null));
    }
  }, [familyId, errorMessage]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "shopping_template") void refresh();
    },
    onReconnect: () => void refresh(),
  });

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(errorCodeOf(err), errorReasonOf(err)));
    } finally {
      setPending(false);
    }
  }

  function view(template: TemplateSummaryDto) {
    void run(async () => {
      setViewing(await apiRequest<TemplateDetail>(`/shopping-templates/${template.id}`));
    });
  }

  function rename(event: FormEvent) {
    event.preventDefault();
    if (!renaming || !renaming.name.trim()) return;
    void run(async () => {
      await apiRequest(`/shopping-templates/${renaming.id}`, {
        method: "PATCH",
        body: { name: renaming.name.trim() },
      });
      setRenaming(null);
      await refresh();
    });
  }

  function remove() {
    if (!deleting) return;
    void run(async () => {
      await apiRequest(`/shopping-templates/${deleting.id}`, { method: "DELETE" });
      setDeleting(null);
      await refresh();
    });
  }

  return (
    <>
      <ErrorText message={error} />
      {templates.length === 0 ? (
        <EmptyState
          icon={LayoutTemplate}
          title={t("emptyTitle")}
          description={t("emptyDescription")}
        />
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {templates.map((template) => (
            <li key={template.id} className="flex items-center gap-1 py-1 pr-1 pl-4">
              <span className="flex min-w-0 flex-1 flex-col py-1">
                <span className="truncate font-medium">{template.name}</span>
                <span className="text-xs text-muted-foreground">
                  {t("itemCount", { count: template.itemCount })}
                </span>
              </span>
              <Button
                variant="ghost"
                className="h-11 gap-1.5 px-3"
                disabled={pending}
                onClick={() => view(template)}
              >
                <ListChecks aria-hidden />
                {t("view")}
              </Button>
              <button
                type="button"
                aria-label={`${tCommon("rename")}: ${template.name}`}
                onClick={() => setRenaming({ id: template.id, name: template.name })}
                className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Pencil aria-hidden className="size-4" />
              </button>
              <button
                type="button"
                aria-label={`${tCommon("delete")}: ${template.name}`}
                onClick={() => setDeleting(template)}
                className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Trash2 aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Sheet
        open={viewing !== null}
        onOpenChange={(open) => !open && setViewing(null)}
        title={viewing?.name ?? ""}
        closeLabel={tCommon("close")}
      >
        <ul className="divide-y rounded-xl border">
          {viewing?.items.map((item) => (
            <li key={item.id} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1 break-words">{item.name}</span>
              <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                {formatQuantity(item.quantity, item.unit)}
              </span>
            </li>
          ))}
        </ul>
      </Sheet>

      <Sheet
        open={renaming !== null}
        onOpenChange={(open) => !open && setRenaming(null)}
        title={tCommon("rename")}
        closeLabel={tCommon("close")}
      >
        {renaming && (
          <form onSubmit={rename} noValidate className="flex flex-col gap-3">
            <Label htmlFor={`${ids}-name`}>{t("title")}</Label>
            <Input
              id={`${ids}-name`}
              value={renaming.name}
              maxLength={100}
              onChange={(event) => setRenaming({ ...renaming, name: event.target.value })}
              className="h-11 text-base md:text-sm"
            />
            <Button type="submit" className="h-11 px-4" disabled={pending || !renaming.name.trim()}>
              {pending ? tCommon("saving") : tCommon("save")}
            </Button>
          </form>
        )}
      </Sheet>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t("deleteConfirmTitle", { name: deleting?.name ?? "" })}
        description={t("deleteConfirmDescription")}
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={remove}
      />
    </>
  );
}
