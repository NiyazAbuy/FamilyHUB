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
import { getNote } from "@/server/services/notes.service";

import { NoteView } from "./note-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Notes");
  return { title: t("title") };
}

export default async function NotePage({ params }: PageProps<"/notes/[noteId]">) {
  const t = await getTranslations("Notes");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-5 md:px-8 md:py-8">
      <Link
        href="/notes"
        className="-ml-2 inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {t("back")}
      </Link>
      <Suspense fallback={<LoadingState />}>
        <NoteContent params={params} />
      </Suspense>
    </div>
  );
}

async function NoteContent({ params }: Pick<PageProps<"/notes/[noteId]">, "params">) {
  const { noteId } = await params;
  const { user } = await requirePageAuth(`/notes/${noteId}`);
  if (!uuidSchema.safeParse(noteId).success) notFound();
  let note;
  try {
    note = await getNote(getDb(), user.id, noteId);
  } catch (error) {
    // Unknown notes, other families' notes and others' private notes look the same.
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  return <NoteView initialNote={note} />;
}
