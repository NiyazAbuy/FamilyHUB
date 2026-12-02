import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";

import { LoadingState } from "@/components/shared/page-shell";
import { isAppError } from "@/lib/errors/app-error";
import { uuidSchema } from "@/lib/validation/http";
import { requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getEvent } from "@/server/services/events.service";
import { getMembers } from "@/server/services/families.service";

import { EventDetailView } from "./event-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Calendar");
  return { title: t("title") };
}

type Props = PageProps<"/calendar/events/[eventId]">;

export default async function EventPage({ params, searchParams }: Props) {
  const t = await getTranslations("Calendar.detail");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-5 md:px-8 md:py-8">
      <Link
        href="/plan?view=month"
        className="-ml-2 inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {t("back")}
      </Link>
      <Suspense fallback={<LoadingState />}>
        <EventContent params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const dateSchema = z.iso.date();

async function EventContent({ params, searchParams }: Props) {
  const { eventId } = await params;
  const { date } = await searchParams;
  const { user } = await requirePageAuth(`/calendar/events/${eventId}`);
  if (!uuidSchema.safeParse(eventId).success) notFound();
  const occurrence =
    typeof date === "string" && dateSchema.safeParse(date).success ? date : undefined;

  const db = getDb();
  let event;
  try {
    event = await getEvent(db, user.id, eventId, occurrence);
  } catch (error) {
    // Unknown, foreign and others' private events look the same.
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const members = await getMembers(db, user.id, event.familyId);
  return <EventDetailView initialEvent={event} members={members} currentUserId={user.id} />;
}
