"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/api/client";
import { PERSON_NAME_MAX } from "@/lib/wishlist";
import type { WishlistDto } from "@/server/services/wishlists.service";

import { ErrorText } from "../shopping/shopping-shared";

import { useWishError } from "./wish-form";

// A list for someone without an account (a child, a grandmother).
export function CreatePersonListSheet({
  familyId,
  open,
  onOpenChange,
}: {
  familyId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("Wishlist.person");
  const tCommon = useTranslations("Common");
  const errorMessage = useWishError();
  const router = useRouter();
  const ids = useId();
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const created = await apiRequest<{ id: string }>(`/families/${familyId}/wishlists`, {
        method: "POST",
        body: { personName: name },
      });
      onOpenChange(false);
      router.push(`/wishlists/${created.id}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("createTitle")}
      description={t("createDescription")}
      closeLabel={tCommon("close")}
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-name`}>{t("nameLabel")}</Label>
          <Input
            id={`${ids}-name`}
            value={name}
            maxLength={PERSON_NAME_MAX}
            placeholder={t("namePlaceholder")}
            onChange={(event) => setName(event.target.value)}
            disabled={pending}
            required
          />
        </div>
        <ErrorText message={error} />
        <Button type="submit" className="h-11" disabled={pending || name.trim() === ""}>
          {t("create")}
        </Button>
      </form>
    </Sheet>
  );
}

// Rename or delete a list kept for someone without an account.
export function PersonListActionsSheet({
  wishlist,
  open,
  onOpenChange,
  onRenamed,
}: {
  wishlist: WishlistDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRenamed: () => void;
}) {
  const t = useTranslations("Wishlist.person");
  const tCommon = useTranslations("Common");
  const errorMessage = useWishError();
  const router = useRouter();
  const ids = useId();
  const [name, setName] = useState(wishlist.name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function rename(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await apiRequest(`/wishlists/${wishlist.id}`, {
        method: "PATCH",
        body: { personName: name, version: wishlist.version },
      });
      onRenamed();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    setPending(true);
    setError(null);
    try {
      await apiRequest(`/wishlists/${wishlist.id}`, { method: "DELETE" });
      setConfirmDelete(false);
      onOpenChange(false);
      router.push("/wishlists");
    } catch (err) {
      setConfirmDelete(false);
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("renameTitle")}
      closeLabel={tCommon("close")}
    >
      <form onSubmit={rename} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-name`}>{t("nameLabel")}</Label>
          <Input
            id={`${ids}-name`}
            value={name}
            maxLength={PERSON_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
            disabled={pending}
            required
          />
        </div>
        <ErrorText message={error} />
        <Button type="submit" className="h-11" disabled={pending || name.trim() === ""}>
          {t("rename")}
        </Button>
        <Button
          type="button"
          variant="destructive"
          className="h-11"
          disabled={pending}
          onClick={() => setConfirmDelete(true)}
        >
          {t("delete")}
        </Button>
      </form>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t("deleteTitle", { name: wishlist.name })}
        description={t("deleteDescription")}
        confirmLabel={t("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={() => void remove()}
      />
    </Sheet>
  );
}
