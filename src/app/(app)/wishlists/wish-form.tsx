"use client";

import { ImagePlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest, errorCodeOf, errorReasonOf } from "@/lib/api/client";
import { ImageFileError, prepareImageUpload } from "@/lib/image-resize";
import { WISH_COMMENT_MAX, WISH_IMAGE_TYPES, WISH_TITLE_MAX, WISH_URL_MAX } from "@/lib/wishlist";
import type { WishDto } from "@/server/services/wishlists.service";

import { ErrorText } from "../shopping/shopping-shared";
import { textareaClass } from "../tasks/tasks-shared";

const WISH_REASONS = [
  "OWN_WISH",
  "NOT_ACTIVE",
  "ALREADY_RESERVED",
  "DUPLICATE_NAME",
  "ONLY_PERSON_LISTS",
] as const;

export function useWishError() {
  const t = useTranslations("Wishlist.reasons");
  const tErrors = useTranslations("Errors");
  return (error: unknown) => {
    const reason = errorReasonOf(error);
    const known = WISH_REASONS.find((candidate) => candidate === reason);
    return known ? t(known) : tErrors(errorCodeOf(error));
  };
}

type Photo =
  { kind: "keep" } | { kind: "remove" } | { kind: "new"; blob: Blob; previewUrl: string };

// New or edited wish. Saving stores the wish first, then its photo: when the
// photo upload fails, the wish is kept, the form stays open with everything
// typed, and the photo can be sent again.
export function WishFormSheet({
  open,
  onOpenChange,
  wishlistId,
  wish,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wishlistId: string;
  wish: WishDto | null;
  onSaved: () => void;
}) {
  const t = useTranslations("Wishlist.form");
  const tCommon = useTranslations("Common");
  const errorMessage = useWishError();
  const ids = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(wish?.title ?? "");
  const [price, setPrice] = useState(wish?.price ?? "");
  const [url, setUrl] = useState(wish?.url ?? "");
  const [comment, setComment] = useState(wish?.comment ?? "");
  const [photo, setPhoto] = useState<Photo>({ kind: "keep" });
  // Set once the wish itself is saved, so a photo retry never creates it twice.
  const [savedId, setSavedId] = useState<string | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewUrl =
    photo.kind === "new"
      ? photo.previewUrl
      : photo.kind === "keep"
        ? (wish?.thumbUrl ?? null)
        : null;

  useEffect(() => {
    if (photo.kind !== "new") return;
    return () => URL.revokeObjectURL(photo.previewUrl);
  }, [photo]);

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const blob = await prepareImageUpload(file);
      setPhoto({ kind: "new", blob, previewUrl: URL.createObjectURL(blob) });
    } catch (err) {
      setError(
        err instanceof ImageFileError && err.reason === "too_large"
          ? t("photoTooLarge")
          : t("photoUnsupported"),
      );
    }
  }

  async function savePhoto(itemId: string): Promise<boolean> {
    try {
      if (photo.kind === "new") {
        await apiRequest(`/wishlist-items/${itemId}/image`, { method: "PUT", file: photo.blob });
      } else if (photo.kind === "remove" && wish?.thumbUrl) {
        await apiRequest(`/wishlist-items/${itemId}/image`, { method: "DELETE" });
      }
      return true;
    } catch (err) {
      setPhotoFailed(true);
      const reason = errorReasonOf(err);
      setError(reason === "UNSUPPORTED_IMAGE" ? t("photoUnsupported") : t("photoFailed"));
      return false;
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setPhotoFailed(false);
    try {
      let itemId = savedId;
      if (!itemId) {
        const fields = { title, price, url, comment };
        if (wish) {
          await apiRequest(`/wishlist-items/${wish.id}`, {
            method: "PATCH",
            body: { version: wish.version, ...fields },
          });
          itemId = wish.id;
        } else {
          itemId = (
            await apiRequest<{ id: string }>(`/wishlists/${wishlistId}/items`, {
              method: "POST",
              body: fields,
            })
          ).id;
        }
        setSavedId(itemId);
        onSaved();
      }
      if (await savePhoto(itemId)) {
        onSaved();
        onOpenChange(false);
      }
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
      title={wish ? t("editTitle") : t("createTitle")}
      closeLabel={tCommon("close")}
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">{t("photoLabel")}</span>
          <input
            ref={fileInput}
            type="file"
            // Without HEIC, iPhones convert their photos to JPEG on upload.
            accept={WISH_IMAGE_TYPES.join(",")}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(event) => {
              void pickPhoto(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          {previewUrl ? (
            <div className="flex items-end gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview or a session-protected photo */}
              <img
                src={previewUrl}
                alt={t("photoAlt")}
                className="aspect-[4/5] w-28 rounded-xl border bg-muted object-cover"
              />
              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => fileInput.current?.click()}
                  disabled={pending}
                >
                  {t("replacePhoto")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setPhoto({ kind: "remove" })}
                  disabled={pending}
                >
                  {t("removePhoto")}
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={pending}
              className="flex aspect-[4/5] w-28 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed text-sm text-muted-foreground outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
            >
              <ImagePlus aria-hidden className="size-6 text-primary" />
              {t("addPhoto")}
            </button>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-title`}>{t("titleLabel")}</Label>
          <Input
            id={`${ids}-title`}
            value={title}
            maxLength={WISH_TITLE_MAX}
            placeholder={t("titlePlaceholder")}
            onChange={(event) => setTitle(event.target.value)}
            disabled={pending || savedId !== null}
            required
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-price`}>{t("priceLabel")}</Label>
          <Input
            id={`${ids}-price`}
            value={price}
            inputMode="decimal"
            placeholder={t("pricePlaceholder")}
            onChange={(event) => setPrice(event.target.value)}
            disabled={pending || savedId !== null}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-url`}>{t("urlLabel")}</Label>
          <Input
            id={`${ids}-url`}
            value={url}
            type="url"
            inputMode="url"
            maxLength={WISH_URL_MAX}
            placeholder={t("urlPlaceholder")}
            onChange={(event) => setUrl(event.target.value)}
            disabled={pending || savedId !== null}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-comment`}>{t("commentLabel")}</Label>
          <textarea
            id={`${ids}-comment`}
            value={comment}
            maxLength={WISH_COMMENT_MAX}
            placeholder={t("commentPlaceholder")}
            onChange={(event) => setComment(event.target.value)}
            disabled={pending || savedId !== null}
            className={textareaClass}
          />
        </div>

        <ErrorText message={error} />
        <Button type="submit" className="h-11" disabled={pending || title.trim() === ""}>
          {pending ? t("saving") : photoFailed ? t("retryPhoto") : t("save")}
        </Button>
      </form>
    </Sheet>
  );
}
