"use client";

import {
  Check,
  ChevronRight,
  ListChecks,
  Lock,
  MessageSquare,
  Play,
  Plus,
  Repeat,
  Search,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { cn } from "cn";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest, errorCodeOf } from "@/lib/api/client";
import { isClosedStatus, TASK_PRIORITIES, type DueState, type TaskPriority } from "@/lib/tasks";
import type { MemberDto } from "@/server/services/families.service";
import type {
  TaskListDto,
  TaskStatusFilter,
  TaskSummaryDto,
  TaskView,
} from "@/server/services/tasks.service";

import { ErrorText, selectClass } from "../shopping/shopping-shared";

import {
  DueBadge,
  memberName,
  PriorityBadge,
  TaskFormSheet,
  useTaskErrorMessage,
} from "./tasks-shared";

const VIEWS: TaskView[] = ["all", "mine", "private"];
const STATUS_FILTERS: TaskStatusFilter[] = ["open", "completed", "cancelled", "all"];
const GROUPS: DueState[] = ["OVERDUE", "TODAY", "UPCOMING", "LATER", "NONE"];

type Filters = {
  view: TaskView;
  status: TaskStatusFilter;
  priority: TaskPriority | "";
  assigneeId: string;
  query: string;
};

function queryString(filters: Filters) {
  const params = new URLSearchParams({ view: filters.view, status: filters.status });
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.assigneeId) params.set("assigneeId", filters.assigneeId);
  if (filters.query.trim()) params.set("query", filters.query.trim());
  return params.toString();
}

export function TasksView({
  familyId,
  currentUserId,
  members,
  initialList,
}: {
  familyId: string;
  currentUserId: string;
  members: MemberDto[];
  initialList: TaskListDto;
}) {
  const t = useTranslations("Tasks");
  const errorMessage = useTaskErrorMessage();
  const router = useRouter();

  const [list, setList] = useState(initialList);
  const [filters, setFilters] = useState<Filters>({
    view: "all",
    status: "open",
    priority: "",
    assigneeId: "",
    query: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(
    async (current: Filters = filters) => {
      try {
        setList(
          await apiRequest<TaskListDto>(`/families/${familyId}/tasks?${queryString(current)}`),
        );
        setError(null);
      } catch (err) {
        setError(errorMessage(err));
      }
    },
    [familyId, filters, errorMessage],
  );

  // Refetch when filters change; typing in the search box is debounced.
  useEffect(() => {
    const timer = setTimeout(() => void refresh(filters), 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when the filters change
  }, [filters]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "task") void refresh();
    },
    onReconnect: () => void refresh(),
  });

  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    setFilters((current) => ({ ...current, [key]: value }));

  async function quickStatus(task: TaskSummaryDto, status: "IN_PROGRESS" | "COMPLETED") {
    setBusyId(task.id);
    setError(null);
    try {
      await apiRequest(`/tasks/${task.id}`, {
        method: "PATCH",
        body: { version: task.version, status },
      });
      setNotice(
        status === "COMPLETED"
          ? t("actions.completed", { title: task.title })
          : t("actions.started", { title: task.title }),
      );
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
      if (errorCodeOf(err) === "CONFLICT") await refresh();
    } finally {
      setBusyId(null);
    }
  }

  const filtered =
    filters.query.trim() !== "" ||
    filters.priority !== "" ||
    filters.assigneeId !== "" ||
    filters.view !== "all" ||
    filters.status !== "open";

  const groups =
    filters.status === "open"
      ? GROUPS.map((key) => ({
          key,
          title: t(`groups.${key}`),
          tasks: list.tasks.filter((task) => task.due === key),
        })).filter((group) => group.tasks.length > 0)
      : [{ key: "all", title: null, tasks: list.tasks }];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={t("viewsLabel")} className="flex gap-1">
          {VIEWS.map((view) => (
            <button
              key={view}
              type="button"
              aria-pressed={filters.view === view}
              onClick={() => setFilter("view", view)}
              className={cn(
                "inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                filters.view === view
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {t(`views.${view}`)}
            </button>
          ))}
        </div>
        <Button className="h-11 gap-2 px-4" onClick={() => setFormOpen(true)}>
          <Plus aria-hidden />
          {t("newTask")}
        </Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label={t("searchLabel")}
            placeholder={t("searchPlaceholder")}
            value={filters.query}
            onChange={(event) => setFilter("query", event.target.value)}
            className="h-11 pl-9 text-base md:text-sm"
          />
        </div>
        <select
          aria-label={t("statusFilter.label")}
          value={filters.status}
          onChange={(event) => setFilter("status", event.target.value as TaskStatusFilter)}
          className={selectClass}
        >
          {STATUS_FILTERS.map((status) => (
            <option key={status} value={status}>
              {t(`statusFilter.${status}`)}
            </option>
          ))}
        </select>
        <select
          aria-label={t("priorityFilter.label")}
          value={filters.priority}
          onChange={(event) => setFilter("priority", event.target.value as TaskPriority | "")}
          className={selectClass}
        >
          <option value="">{t("priorityFilter.any")}</option>
          {TASK_PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {t(`priority.${priority}`)}
            </option>
          ))}
        </select>
        <select
          aria-label={t("assigneeFilter.label")}
          value={filters.assigneeId}
          onChange={(event) => setFilter("assigneeId", event.target.value)}
          className={selectClass}
        >
          <option value="">{t("assigneeFilter.any")}</option>
          {members.map((member) => (
            <option key={member.userId} value={member.userId}>
              {memberName(member)}
            </option>
          ))}
        </select>
      </div>

      <ErrorText message={error} />
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>

      {list.tasks.length === 0 ? (
        filtered ? (
          <p className="text-sm text-muted-foreground">{t("nothingFound")}</p>
        ) : (
          <EmptyState
            icon={ListChecks}
            title={t("emptyTitle")}
            description={t("emptyDescription")}
          />
        )
      ) : (
        groups.map((group) => (
          <section key={group.key} className="flex flex-col gap-2">
            {group.title && (
              <h2
                className={cn(
                  "text-base font-semibold",
                  group.key === "OVERDUE" && "text-destructive",
                )}
              >
                {group.title} ({group.tasks.length})
              </h2>
            )}
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {group.tasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  today={list.today}
                  busy={busyId === task.id}
                  onStatus={(status) => void quickStatus(task, status)}
                />
              ))}
            </ul>
          </section>
        ))
      )}

      <TaskFormSheet
        open={formOpen}
        onOpenChange={setFormOpen}
        familyId={familyId}
        members={members}
        currentUserId={currentUserId}
        onDone={({ id, title }) => {
          setFormOpen(false);
          setNotice(t("form.created", { title }));
          router.push(`/tasks/${id}`);
        }}
      />
    </>
  );
}

function TaskRow({
  task,
  today,
  busy,
  onStatus,
}: {
  task: TaskSummaryDto;
  today: string;
  busy: boolean;
  onStatus: (status: "IN_PROGRESS" | "COMPLETED") => void;
}) {
  const t = useTranslations("Tasks");
  const closed = isClosedStatus(task.status);

  return (
    <li className="flex items-center gap-1 pr-1">
      <Link
        href={`/tasks/${task.id}`}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 px-4 py-2.5 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span
            className={cn(
              "font-medium break-words",
              closed && "text-muted-foreground line-through",
            )}
          >
            {task.title}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {task.status !== "NEW" && (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 font-medium",
                  task.status === "IN_PROGRESS" ? "bg-primary/10 text-primary" : "bg-muted",
                )}
              >
                {t(`status.${task.status}`)}
              </span>
            )}
            <DueBadge task={task} today={today} />
            <PriorityBadge priority={task.priority} />
            <span>
              {task.assignees.length > 0
                ? task.assignees.map((a) => a.name).join(", ")
                : t("unassigned")}
            </span>
            {task.checklist.total > 0 && (
              <span className="inline-flex items-center gap-1">
                <ListChecks aria-hidden className="size-3.5" />
                {t("checklistCount", task.checklist)}
              </span>
            )}
            {task.commentCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <MessageSquare aria-hidden className="size-3.5" />
                {t("commentCount", { count: task.commentCount })}
              </span>
            )}
            {task.recurring && (
              <span className="inline-flex items-center gap-1">
                <Repeat aria-hidden className="size-3.5" />
                {t("recurring")}
              </span>
            )}
            {task.visibility === "PRIVATE" && (
              <span className="inline-flex items-center gap-1">
                <Lock aria-hidden className="size-3.5" />
                {t("private")}
              </span>
            )}
          </span>
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </Link>
      {task.status === "NEW" && (
        <Button
          variant="ghost"
          className="size-11 shrink-0"
          aria-label={t("actions.startTask", { title: task.title })}
          title={t("actions.start")}
          disabled={busy}
          onClick={() => onStatus("IN_PROGRESS")}
        >
          <Play aria-hidden />
        </Button>
      )}
      {!closed && (
        <Button
          variant="ghost"
          className="size-11 shrink-0 text-primary"
          aria-label={t("actions.completeTask", { title: task.title })}
          title={t("actions.complete")}
          disabled={busy}
          onClick={() => onStatus("COMPLETED")}
        >
          <Check aria-hidden />
        </Button>
      )}
    </li>
  );
}
