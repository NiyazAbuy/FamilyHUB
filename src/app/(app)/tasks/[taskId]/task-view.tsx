"use client";

import { Check, Lock, Pencil, Play, Plus, Repeat, RotateCcw, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useId, useState, type FormEvent } from "react";

import { cn } from "cn";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf } from "@/lib/api/client";
import {
  CHECKLIST_TITLE_MAX,
  isClosedStatus,
  TASK_COMMENT_MAX,
  type TaskStatus,
} from "@/lib/tasks";
import type { MemberDto } from "@/server/services/families.service";
import type { CommentDto, TaskDetailDto } from "@/server/services/tasks.service";

import { ErrorText } from "../../shopping/shopping-shared";
import {
  DueBadge,
  PriorityBadge,
  TaskFormSheet,
  textareaClass,
  useRecurrenceSummary,
  useTaskErrorMessage,
} from "../tasks-shared";

export function TaskDetailView({
  initialTask,
  members,
  currentUserId,
}: {
  initialTask: TaskDetailDto;
  members: MemberDto[];
  currentUserId: string;
}) {
  const t = useTranslations("Tasks");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const errorMessage = useTaskErrorMessage();
  const recurrenceSummary = useRecurrenceSummary();
  const router = useRouter();
  const ids = useId();

  const [task, setTask] = useState(initialTask);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editKey, setEditKey] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [checklistTitle, setChecklistTitle] = useState("");
  const [comment, setComment] = useState("");
  const [editingComment, setEditingComment] = useState<{ id: string; body: string } | null>(null);
  const [deletingComment, setDeletingComment] = useState<CommentDto | null>(null);

  const refresh = useCallback(async () => {
    try {
      setTask(await apiRequest<TaskDetailDto>(`/tasks/${task.id}`));
    } catch (err) {
      if (errorCodeOf(err) === "NOT_FOUND") {
        router.replace("/plan");
        return;
      }
      setError(errorMessage(err));
    }
  }, [task.id, router, errorMessage]);

  useFamilyEvents(task.familyId, {
    onChange: (event) => {
      if (event.entity === "task" && event.id === task.id) void refresh();
    },
    onReconnect: () => void refresh(),
  });

  // Runs a mutation, then reloads the task. Returns false on failure.
  async function mutate(action: () => Promise<unknown>): Promise<boolean> {
    setPending(true);
    setError(null);
    try {
      await action();
      await refresh();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      if (errorCodeOf(err) === "CONFLICT") await refresh();
      return false;
    } finally {
      setPending(false);
    }
  }

  const setStatus = (status: TaskStatus) =>
    mutate(() =>
      apiRequest(`/tasks/${task.id}`, {
        method: "PATCH",
        body: { version: task.version, status },
      }),
    );

  // The tick shows at once; a failed request reloads the server state.
  async function toggleItem(itemId: string, isCompleted: boolean) {
    setTask((current) => {
      const items = current.checklistItems.map((item) =>
        item.id === itemId ? { ...item, isCompleted } : item,
      );
      return {
        ...current,
        checklistItems: items,
        checklist: { done: items.filter((item) => item.isCompleted).length, total: items.length },
      };
    });
    setError(null);
    try {
      await apiRequest(`/task-checklist-items/${itemId}`, {
        method: "PATCH",
        body: { isCompleted },
      });
    } catch (err) {
      setError(errorMessage(err));
      await refresh();
    }
  }

  async function addChecklistItem(event: FormEvent) {
    event.preventDefault();
    const title = checklistTitle.trim();
    if (!title) return;
    const ok = await mutate(() =>
      apiRequest(`/tasks/${task.id}/checklist`, { method: "POST", body: { title } }),
    );
    if (ok) setChecklistTitle("");
  }

  async function submitComment(event: FormEvent) {
    event.preventDefault();
    const body = comment.trim();
    if (!body) return;
    const ok = await mutate(() =>
      apiRequest(`/tasks/${task.id}/comments`, { method: "POST", body: { body } }),
    );
    if (ok) setComment("");
  }

  async function saveComment(event: FormEvent) {
    event.preventDefault();
    if (!editingComment) return;
    const body = editingComment.body.trim();
    if (!body) return;
    const ok = await mutate(() =>
      apiRequest(`/task-comments/${editingComment.id}`, { method: "PATCH", body: { body } }),
    );
    if (ok) setEditingComment(null);
  }

  const closed = isClosedStatus(task.status);
  const formatDateTime = (iso: string) =>
    format.dateTime(new Date(iso), {
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <>
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={cn(
              "rounded-full px-2 py-0.5 font-medium",
              task.status === "IN_PROGRESS"
                ? "bg-primary/10 text-primary"
                : "bg-muted text-muted-foreground",
            )}
          >
            {t(`status.${task.status}`)}
          </span>
          <DueBadge task={task} today={task.today} />
          <PriorityBadge priority={task.priority} />
          {task.visibility === "PRIVATE" && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <Lock aria-hidden className="size-3.5" />
              {t("private")}
            </span>
          )}
        </div>
        <h1
          className={cn(
            "text-2xl font-semibold text-balance break-words",
            closed && "text-muted-foreground",
          )}
        >
          {task.title}
        </h1>
        {task.completedAt && (
          <p className="text-sm text-muted-foreground">
            {t("detail.completedAt", { date: formatDateTime(task.completedAt) })}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {task.status === "NEW" && (
            <Button
              variant="outline"
              className="h-11 gap-2 px-4"
              disabled={pending}
              onClick={() => void setStatus("IN_PROGRESS")}
            >
              <Play aria-hidden />
              {t("actions.start")}
            </Button>
          )}
          {!closed && (
            <Button
              className="h-11 gap-2 px-4"
              disabled={pending}
              onClick={() => void setStatus("COMPLETED")}
            >
              <Check aria-hidden />
              {t("actions.complete")}
            </Button>
          )}
          {closed && (
            <Button
              variant="outline"
              className="h-11 gap-2 px-4"
              disabled={pending}
              onClick={() => void setStatus("IN_PROGRESS")}
            >
              <RotateCcw aria-hidden />
              {t("actions.reopen")}
            </Button>
          )}
          <Button
            variant="outline"
            className="h-11 gap-2 px-4"
            disabled={pending}
            onClick={() => {
              setEditKey((key) => key + 1);
              setEditOpen(true);
            }}
          >
            <Pencil aria-hidden />
            {t("detail.edit")}
          </Button>
          {!closed && (
            <Button
              variant="ghost"
              className="h-11 gap-2 px-4"
              disabled={pending}
              onClick={() => void setStatus("CANCELLED")}
            >
              <X aria-hidden />
              {t("actions.cancel")}
            </Button>
          )}
        </div>
        <ErrorText message={error} />
      </header>

      {task.description && (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">{t("detail.description")}</h2>
          <p className="break-words whitespace-pre-wrap">{task.description}</p>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">{t("detail.assignees")}</h2>
        {task.assignees.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("unassigned")}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {task.assignees.map((person) => (
              <li
                key={person.userId}
                className="flex items-center gap-2 rounded-full border bg-card py-1 pr-3 pl-1"
              >
                <UserAvatar
                  name={person.name}
                  photoUrl={person.photoUrl}
                  className="size-7 text-xs"
                />
                <span className="text-sm">{person.name}</span>
              </li>
            ))}
          </ul>
        )}
        {task.recurrence && (
          <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <Repeat aria-hidden className="size-4" />
            {t("detail.recurrence")}: {recurrenceSummary(task.recurrence)}
          </p>
        )}
        {task.creator && (
          <p className="text-sm text-muted-foreground">
            {t("detail.createdBy", { name: task.creator.name })}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">
          {t("detail.checklist")}
          {task.checklist.total > 0 && (
            <span className="ml-2 font-normal text-muted-foreground tabular-nums">
              {task.checklist.done}/{task.checklist.total}
            </span>
          )}
        </h2>
        {task.checklistItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("detail.checklistEmpty")}</p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {task.checklistItems.map((item) => (
              <li key={item.id} className="flex items-center gap-1 pr-1">
                <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 px-4">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-primary"
                    checked={item.isCompleted}
                    aria-label={t("detail.toggleItem", { title: item.title })}
                    onChange={(event) => void toggleItem(item.id, event.target.checked)}
                  />
                  <span
                    className={cn(
                      "min-w-0 break-words",
                      item.isCompleted && "text-muted-foreground line-through",
                    )}
                  >
                    {item.title}
                  </span>
                </label>
                <Button
                  variant="ghost"
                  className="size-11 shrink-0 text-muted-foreground"
                  aria-label={t("detail.deleteItem", { title: item.title })}
                  disabled={pending}
                  onClick={() =>
                    void mutate(() =>
                      apiRequest(`/task-checklist-items/${item.id}`, { method: "DELETE" }),
                    )
                  }
                >
                  <Trash2 aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form className="flex gap-2" onSubmit={addChecklistItem}>
          <Input
            aria-label={t("detail.checklistLabel")}
            placeholder={t("detail.checklistPlaceholder")}
            value={checklistTitle}
            maxLength={CHECKLIST_TITLE_MAX}
            onChange={(event) => setChecklistTitle(event.target.value)}
            className="h-11 text-base md:text-sm"
          />
          <Button
            type="submit"
            variant="outline"
            className="h-11 shrink-0 gap-2 px-4"
            disabled={pending || !checklistTitle.trim()}
          >
            <Plus aria-hidden />
            {t("detail.checklistAdd")}
          </Button>
        </form>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">{t("detail.comments")}</h2>
        {task.comments.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("detail.commentsEmpty")}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {task.comments.map((item) => (
              <li key={item.id} className="flex gap-3">
                <UserAvatar
                  name={item.author.name}
                  photoUrl={item.author.photoUrl}
                  className="size-8 text-xs"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-xl border bg-card px-3 py-2">
                  <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{item.author.name}</span>
                    <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
                    {item.edited && <span>({t("detail.edited")})</span>}
                  </div>
                  {editingComment?.id === item.id ? (
                    <form className="flex flex-col gap-2" onSubmit={saveComment}>
                      <textarea
                        aria-label={t("detail.editComment")}
                        value={editingComment.body}
                        maxLength={TASK_COMMENT_MAX}
                        onChange={(event) =>
                          setEditingComment({ id: item.id, body: event.target.value })
                        }
                        className={textareaClass}
                      />
                      <div className="flex gap-2">
                        <Button type="submit" className="h-11 px-4" disabled={pending}>
                          {tCommon("save")}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-11 px-4"
                          onClick={() => setEditingComment(null)}
                        >
                          {tCommon("cancel")}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <p className="break-words whitespace-pre-wrap">{item.body}</p>
                  )}
                  {item.mine && editingComment?.id !== item.id && (
                    <div className="-mb-1 flex gap-1">
                      <Button
                        variant="ghost"
                        className="h-9 gap-1.5 px-2 text-xs text-muted-foreground"
                        onClick={() => setEditingComment({ id: item.id, body: item.body })}
                      >
                        <Pencil aria-hidden className="size-3.5" />
                        {t("detail.editComment")}
                      </Button>
                      <Button
                        variant="ghost"
                        className="h-9 gap-1.5 px-2 text-xs text-muted-foreground"
                        onClick={() => setDeletingComment(item)}
                      >
                        <Trash2 aria-hidden className="size-3.5" />
                        {t("detail.deleteComment")}
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <form className="flex flex-col gap-2" onSubmit={submitComment}>
          <label htmlFor={`${ids}-comment`} className="sr-only">
            {t("detail.commentLabel")}
          </label>
          <textarea
            id={`${ids}-comment`}
            placeholder={t("detail.commentPlaceholder")}
            value={comment}
            maxLength={TASK_COMMENT_MAX}
            onChange={(event) => setComment(event.target.value)}
            className={textareaClass}
          />
          <Button
            type="submit"
            className="h-11 self-end px-4"
            disabled={pending || !comment.trim()}
          >
            {t("detail.commentSubmit")}
          </Button>
        </form>
      </section>

      <div className="border-t pt-4">
        <Button
          variant="ghost"
          className="h-11 gap-2 px-3 text-destructive hover:text-destructive"
          disabled={pending}
          onClick={() => setConfirmDelete(true)}
        >
          <Trash2 aria-hidden />
          {t("detail.deleteTask")}
        </Button>
      </div>

      <TaskFormSheet
        key={editKey}
        open={editOpen}
        onOpenChange={setEditOpen}
        familyId={task.familyId}
        members={members}
        currentUserId={currentUserId}
        task={task}
        onConflict={() => void refresh()}
        onDone={() => {
          setEditOpen(false);
          void refresh();
        }}
      />

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t("detail.deleteConfirmTitle", { title: task.title })}
        description={[
          task.visibility === "PRIVATE"
            ? t("detail.deleteConfirmPrivate")
            : t("detail.deleteConfirmText"),
          task.recurring ? t("detail.deleteConfirmRecurring") : "",
        ]
          .filter(Boolean)
          .join(" ")}
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={async () => {
          setPending(true);
          try {
            await apiRequest(`/tasks/${task.id}`, { method: "DELETE" });
            router.replace("/plan");
          } catch (err) {
            setError(errorMessage(err));
            setConfirmDelete(false);
          } finally {
            setPending(false);
          }
        }}
      />

      <ConfirmDialog
        open={deletingComment !== null}
        onOpenChange={(open) => !open && setDeletingComment(null)}
        title={t("detail.deleteCommentConfirm")}
        description={t("detail.deleteCommentText")}
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={async () => {
          const target = deletingComment;
          setDeletingComment(null);
          if (target) {
            await mutate(() => apiRequest(`/task-comments/${target.id}`, { method: "DELETE" }));
          }
        }}
      />
    </>
  );
}
