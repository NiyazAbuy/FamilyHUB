"use client";

import {
  Archive,
  ArchiveRestore,
  BookmarkPlus,
  BookOpen,
  ChevronRight,
  History,
  LayoutTemplate,
  ListTree,
  Pencil,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, errorReasonOf, newIdempotencyKey } from "@/lib/api/client";
import type { ShoppingListDto } from "@/server/services/shopping.service";
import type { TemplateSummaryDto } from "@/server/services/templates.service";

import { ErrorText, useErrorMessage } from "../shopping-shared";

type Mode = "menu" | "rename" | "saveTemplate" | "applyTemplate";

export function ListActionsSheet({
  open,
  onOpenChange,
  familyId,
  list,
  onListChanged,
  onItemsChanged,
  onNotice,
  onConflict,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  familyId: string;
  list: ShoppingListDto;
  onListChanged: (list: ShoppingListDto) => void;
  onItemsChanged: () => void;
  onNotice: (message: string) => void;
  onConflict: () => Promise<void>;
}) {
  const t = useTranslations("Shopping.list");
  const tMenu = useTranslations("Shopping.menu");
  const tTemplates = useTranslations("Shopping.templates");
  const tCommon = useTranslations("Common");
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const ids = useId();

  const [mode, setMode] = useState<Mode>("menu");
  const [text, setText] = useState("");
  const [templates, setTemplates] = useState<TemplateSummaryDto[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"archive" | "delete" | null>(null);
  const applyKeys = useRef(new Map<string, string>());

  const archived = list.status === "ARCHIVED";

  function close() {
    onOpenChange(false);
    setMode("menu");
    setError(null);
  }

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      const code = errorCodeOf(err);
      setError(errorMessage(code, errorReasonOf(err)));
      if (code === "CONFLICT") await onConflict();
    } finally {
      setPending(false);
    }
  }

  const patchList = (body: Record<string, unknown>) =>
    run(async () => {
      const updated = await apiRequest<ShoppingListDto>(`/shopping-lists/${list.id}`, {
        method: "PATCH",
        body: { version: list.version, ...body },
      });
      onListChanged(updated);
      setConfirm(null);
      close();
    });

  function rename(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    void patchList({ title: text.trim() });
  }

  function saveTemplate(event: FormEvent) {
    event.preventDefault();
    const name = text.trim();
    if (!name) return;
    void run(async () => {
      await apiRequest(`/families/${familyId}/shopping-templates`, {
        method: "POST",
        body: { name, fromListId: list.id },
      });
      onNotice(t("templateSaved", { name }));
      close();
    });
  }

  function openApply() {
    setMode("applyTemplate");
    setTemplates(null);
    void run(async () => {
      setTemplates(
        await apiRequest<TemplateSummaryDto[]>(`/families/${familyId}/shopping-templates`),
      );
    });
  }

  function applyTemplate(template: TemplateSummaryDto) {
    let key = applyKeys.current.get(template.id);
    if (!key) {
      key = newIdempotencyKey();
      applyKeys.current.set(template.id, key);
    }
    const idempotencyKey = key;
    void run(async () => {
      const result = await apiRequest<{ added: number }>(
        `/shopping-templates/${template.id}/apply`,
        { method: "POST", body: { listId: list.id }, idempotencyKey },
      );
      applyKeys.current.delete(template.id);
      onNotice(t("templateApplied", { count: result.added }));
      onItemsChanged();
      close();
    });
  }

  function removeList() {
    void run(async () => {
      await apiRequest(`/shopping-lists/${list.id}`, { method: "DELETE" });
      setConfirm(null);
      close();
      router.replace("/shopping");
    });
  }

  const titles: Record<Mode, string> = {
    menu: t("actions"),
    rename: t("renameTitle"),
    saveTemplate: t("saveAsTemplate"),
    applyTemplate: t("applyTemplate"),
  };

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(next) => (next ? onOpenChange(true) : close())}
        title={titles[mode]}
        closeLabel={tCommon("close")}
      >
        {mode === "menu" && (
          <ul className="-mx-2 flex flex-col">
            {archived ? (
              <MenuItem
                icon={ArchiveRestore}
                label={t("restoreList")}
                disabled={pending}
                onClick={() => patchList({ status: "ACTIVE" })}
              />
            ) : (
              <>
                <MenuItem icon={LayoutTemplate} label={t("applyTemplate")} onClick={openApply} />
                <MenuItem
                  icon={Pencil}
                  label={tCommon("rename")}
                  onClick={() => {
                    setText(list.title);
                    setMode("rename");
                  }}
                />
              </>
            )}
            <MenuItem
              icon={BookmarkPlus}
              label={t("saveAsTemplate")}
              onClick={() => {
                setText(list.title);
                setMode("saveTemplate");
              }}
            />
            {!archived && (
              <MenuItem icon={Archive} label={t("archive")} onClick={() => setConfirm("archive")} />
            )}
            <MenuItem
              icon={Trash2}
              label={t("deleteList")}
              destructive
              onClick={() => setConfirm("delete")}
            />
            <li aria-hidden className="mx-3 my-1 border-t" />
            <MenuLink icon={ListTree} label={tMenu("allLists")} href="/shopping/lists" />
            <MenuLink icon={LayoutTemplate} label={tMenu("templates")} href="/shopping/templates" />
            <MenuLink icon={BookOpen} label={tMenu("catalog")} href="/shopping/catalog" />
            <MenuLink icon={History} label={tMenu("history")} href="/shopping/history" />
          </ul>
        )}

        {(mode === "rename" || mode === "saveTemplate") && (
          <form
            onSubmit={mode === "rename" ? rename : saveTemplate}
            noValidate
            className="flex flex-col gap-3"
          >
            <Label htmlFor={`${ids}-text`}>
              {mode === "rename" ? t("renameTitle") : t("templateNameLabel")}
            </Label>
            <Input
              id={`${ids}-text`}
              value={text}
              maxLength={100}
              onChange={(event) => setText(event.target.value)}
              className="h-11 text-base md:text-sm"
            />
            <Button type="submit" className="h-11 px-4" disabled={pending || !text.trim()}>
              {pending ? tCommon("saving") : tCommon("save")}
            </Button>
          </form>
        )}

        {mode === "applyTemplate" &&
          (templates === null ? (
            <p role="status" className="text-sm text-muted-foreground">
              {tCommon("loading")}
            </p>
          ) : templates.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("applyTemplateEmpty")}</p>
          ) : (
            <ul className="-mx-2 flex flex-col">
              {templates.map((template) => (
                <MenuItem
                  key={template.id}
                  icon={LayoutTemplate}
                  label={template.name}
                  hint={tTemplates("itemCount", { count: template.itemCount })}
                  disabled={pending}
                  onClick={() => applyTemplate(template)}
                />
              ))}
            </ul>
          ))}

        <ErrorText message={error} />
      </Sheet>

      <ConfirmDialog
        open={confirm === "archive"}
        onOpenChange={(next) => !next && setConfirm(null)}
        title={t("archiveConfirmTitle")}
        description={t("archiveConfirmDescription")}
        confirmLabel={t("archive")}
        cancelLabel={tCommon("cancel")}
        pending={pending}
        onConfirm={() => patchList({ status: "ARCHIVED" })}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(next) => !next && setConfirm(null)}
        title={t("deleteConfirmTitle")}
        description={t("deleteConfirmDescription")}
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={removeList}
      />
    </>
  );
}

const menuRowClass =
  "flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";

function MenuLink({ icon: Icon, label, href }: { icon: LucideIcon; label: string; href: string }) {
  return (
    <li>
      <Link href={href} className={menuRowClass}>
        <Icon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}

function MenuItem({
  icon: Icon,
  label,
  hint,
  destructive = false,
  disabled = false,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  destructive?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className={`${menuRowClass} ${destructive ? "text-destructive" : ""}`}
      >
        <Icon aria-hidden className="size-5 shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{label}</span>
          {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
}
