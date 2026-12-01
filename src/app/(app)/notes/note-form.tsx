"use client";

import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorCodeOf, errorReasonOf } from "@/lib/api/client";
import type { TaskVisibility } from "@/lib/tasks";

import { ErrorText, selectClass } from "../shopping/shopping-shared";
import { textareaClass } from "../tasks/tasks-shared";

export type NoteDraft = {
  title: string;
  content: string;
  tags: string[];
  visibility: TaskVisibility;
  isPinned: boolean;
};

export function useNoteError() {
  const t = useTranslations("Notes.reasons");
  const tErrors = useTranslations("Errors");
  const tShopping = useTranslations("Shopping");
  return (error: unknown) => {
    if (errorReasonOf(error) === "ONLY_OWNER_CAN_CHANGE_VISIBILITY") {
      return t("ONLY_OWNER_CAN_CHANGE_VISIBILITY");
    }
    const code = errorCodeOf(error);
    return code === "CONFLICT" ? tShopping("conflict") : tErrors(code);
  };
}

// Shared by "new note" and "edit note". Input survives failed requests.
export function NoteForm({
  initial,
  canChangeVisibility,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: NoteDraft;
  canChangeVisibility: boolean;
  submitLabel: string;
  onSubmit: (draft: NoteDraft) => Promise<string | null>;
  onCancel?: () => void;
}) {
  const t = useTranslations("Notes.form");
  const tCommon = useTranslations("Common");
  const ids = useId();
  const [title, setTitle] = useState(initial.title);
  const [content, setContent] = useState(initial.content);
  const [tags, setTags] = useState(initial.tags.join(", "));
  const [visibility, setVisibility] = useState(initial.visibility);
  const [isPinned, setIsPinned] = useState(initial.isPinned);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) {
      setError(t("titleRequired"));
      return;
    }
    setPending(true);
    setError(null);
    const failure = await onSubmit({
      title: title.trim(),
      content,
      tags: tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      visibility,
      isPinned,
    });
    setPending(false);
    setError(failure);
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-title`}>{t("titleLabel")}</Label>
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
          className="h-11 text-base md:text-sm"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-content`}>{t("contentLabel")}</Label>
        <textarea
          id={`${ids}-content`}
          value={content}
          maxLength={20000}
          onChange={(e) => setContent(e.target.value)}
          className={`${textareaClass} min-h-48`}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-tags`}>{t("tagsLabel")}</Label>
        <Input
          id={`${ids}-tags`}
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          aria-describedby={`${ids}-tags-hint`}
          className="h-11 text-base md:text-sm"
        />
        <p id={`${ids}-tags-hint`} className="text-xs text-muted-foreground">
          {t("tagsHint")}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-visibility`}>{t("visibilityLabel")}</Label>
          <select
            id={`${ids}-visibility`}
            value={visibility}
            disabled={!canChangeVisibility}
            onChange={(e) => setVisibility(e.target.value as TaskVisibility)}
            className={selectClass}
          >
            <option value="FAMILY">{t("visibility.FAMILY")}</option>
            <option value="PRIVATE">{t("visibility.PRIVATE")}</option>
          </select>
          {visibility === "PRIVATE" && (
            <p className="text-xs text-muted-foreground">{t("privateHint")}</p>
          )}
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 self-end rounded-lg px-2 hover:bg-muted/50">
          <input
            type="checkbox"
            className="size-5 accent-primary"
            checked={isPinned}
            onChange={(e) => setIsPinned(e.target.checked)}
          />
          <span className="text-sm">{t("pinLabel")}</span>
        </label>
      </div>
      <ErrorText message={error} />
      <div className="flex gap-2">
        <Button type="submit" className="h-11 px-5" disabled={pending}>
          {pending ? tCommon("saving") : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" className="h-11 px-4" onClick={onCancel}>
            {t("cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}
