import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState } from "@/components/shared/page-shell";
import { isAppError } from "@/lib/errors/app-error";
import { uuidSchema } from "@/lib/validation/http";
import { requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getMembers } from "@/server/services/families.service";
import { getTask } from "@/server/services/tasks.service";

import { TaskDetailView } from "./task-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Tasks");
  return { title: t("title") };
}

export default async function TaskPage({ params }: PageProps<"/tasks/[taskId]">) {
  const t = await getTranslations("Tasks.detail");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-5 md:px-8 md:py-8">
      <Link
        href="/tasks"
        className="-ml-2 inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {t("back")}
      </Link>
      <Suspense fallback={<LoadingState />}>
        <TaskContent params={params} />
      </Suspense>
    </div>
  );
}

async function TaskContent({ params }: Pick<PageProps<"/tasks/[taskId]">, "params">) {
  const { taskId } = await params;
  const { user } = await requirePageAuth(`/tasks/${taskId}`);
  if (!uuidSchema.safeParse(taskId).success) notFound();

  const db = getDb();
  let task;
  try {
    task = await getTask(db, user.id, taskId);
  } catch (error) {
    // Unknown tasks, other families' tasks and others' private tasks look the same.
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const members = await getMembers(db, user.id, task.familyId);
  return <TaskDetailView initialTask={task} members={members} currentUserId={user.id} />;
}
