"use client";

import { useState, type ReactNode } from "react";
import type { PictureRef } from "@/lib/api/pictures";
import type { PictureAllowance } from "@/lib/usage/pictures";
import { pictureSignature, type PictureLine, type PictureMode } from "@/lib/pictures/prompt";
import type { RoomKind } from "@/lib/engine/rooms";
import type { PhotoFrom } from "@/lib/pictures/listing-photo";
import { KEEP_UNSAVED_DAYS } from "@/lib/pictures/keep";
import { Icon } from "@/components/ui/icon";

/** The pictures of one result or deal, shared by its room views (components/report/result-view.tsx holds them). */
export interface PictureKit {
  /** Pictures are set up on this site (storage and the picture service). */
  enabled: boolean;
  list: PictureRef[];
  add(ref: PictureRef): void;
  allowance: PictureAllowance | null;
  setAllowance(a: PictureAllowance): void;
  /** The saved deal new pictures are added to; null while the result is not saved (Save then keeps them). */
  dealId: string | null;
}

const fileUrl = (id: string, file: "after" | "source") => `/api/v1/pictures/${id}/${file}`;

/** The photo's address did not give it (a listing photo its site no longer gives, say). */
class PhotoUnavailable extends Error {}

/** The "before" of a picture, by whose photo it was made from. */
const BEFORE_WORD: Record<PhotoFrom, string> = { own: "Before · your photo", listing: "Before · listing photo", link: "Before · photo from your link" };

/**
 * The room's photo, resized in this browser, as base64 JPEG (long side 1600): what the picture service is given. A
 * listing's photo comes from RenoFlip's own address (lib/api/listing-photo.ts), so the page may draw it like an upload.
 */
async function photoToSend(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new PhotoUnavailable();
  const blob = await res.blob();
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const jpeg: Blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no jpeg"))), "image/jpeg", 0.88));
  const bytes = new Uint8Array(await jpeg.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Before and after of one picture, laid one over the other, with a slider (arrow keys work on it). `onMissing` is
 * called when either file is not there any more (a picture cleaned away from a result left unsaved for a week).
 */
function BeforeAfter({ before, after, label, beforeLabel, onMissing }: { before: string; after: string; label: string; beforeLabel: string; onMissing(): void }) {
  const [split, setSplit] = useState(50);
  return (
    <div className="space-y-2" data-picture-viewer>
      <div className="relative overflow-hidden rounded-[12px] bg-ink-100">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={before} alt="The photo of the room the picture was made from, as it is" className="block w-full" onError={onMissing} data-picture-before />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={after} alt={`${label}: the same photo after the work, drawn by AI`} className="h-full w-full object-fill" onError={onMissing} data-picture-after />
        </div>
        <span className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-white/90" style={{ left: `${split}%` }} aria-hidden />
        <span className="absolute left-3 top-3 rounded-md bg-black/65 px-2 py-1 text-[11px] font-semibold text-white" data-picture-before-label>
          {beforeLabel}
        </span>
        <span className="absolute right-3 top-3 rounded-md bg-black/65 px-2 py-1 text-[11px] font-semibold text-white" data-picture-label>
          {label}
        </span>
      </div>
      <label className="flex items-center gap-3 text-xs text-ink-500 print:hidden">
        <span className="shrink-0">Before</span>
        <input
          type="range"
          min={0}
          max={100}
          value={split}
          onChange={(e) => setSplit(Number(e.target.value))}
          className="range min-w-0 flex-1"
          aria-label="Compare the photo with the AI picture"
          aria-valuetext={`${100 - split}% of the picture shows the AI concept`}
          data-picture-slider
        />
        <span className="shrink-0">After</span>
      </label>
    </div>
  );
}

/** The month's allowance in words. Every number is the server's own (the limits it enforces), never one typed here. */
const allowanceWords = (a: PictureAllowance | null) =>
  !a
    ? "Renovation and staging pictures have a monthly allowance, free on your plan."
    : a.unread
      ? `${a.picture.limit} renovation pictures and ${a.stage.limit} staging pictures a month, free on your plan.`
      : `${Math.max(0, a.picture.limit - a.picture.used)} of ${a.picture.limit} renovation pictures and ${Math.max(0, a.stage.limit - a.stage.used)} of ${a.stage.limit} staging pictures left this month, free on your plan.`;

/**
 * A room's picture area (2026-11-28): its photo (`photo`, the room view's own), and, when asked, an AI picture of the
 * same photo after the work the plan chose for the room's lines, or staged. A picture already made for the same work
 * is shown again, not made (and paid for) twice; one made for an earlier plan is shown as that, with the way to make
 * it again. The photo is the one the room view shows: the person's own, the listing's, or one they added there
 * (`addPhoto` is the room view's control for that); a picture's "before" is always the photo it was made from, as kept
 * with it.
 */
export function RoomPicture({ kit, room, kind, lines, photoUrl, photoFrom, photoKey, photo, addPhoto }: { kit: PictureKit; room: string; kind: RoomKind; lines: PictureLine[]; photoUrl: string | null; photoFrom: PhotoFrom | null; photoKey?: string | null; photo: ReactNode; addPhoto?: ReactNode }) {
  const [view, setView] = useState<"photo" | PictureMode>("photo");
  const [busy, setBusy] = useState<PictureMode | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Pictures whose files are no longer kept (found when they fail to load), and whether to say so.
  const [gone, setGone] = useState<string[]>([]);
  const [lost, setLost] = useState(false);
  const mine = kit.list.filter((r) => r.room === room && r.kind === kind && !gone.includes(r.id));
  // The photo a new picture is made from: the one on this screen, or the one kept with an earlier picture of the room.
  const stored = mine[mine.length - 1] ?? null;
  // The pictures of the photo on show: the same work drawn on another photo of the room (the listing's, then the
  // person's own) is another picture. A picture from before photos were named matches any photo.
  const key = photoUrl ? (photoKey ?? null) : (stored?.photoKey ?? null);
  const here = mine.filter((r) => !key || !r.photoKey || r.photoKey === key);
  const latest = (mode: PictureMode) => [...here].reverse().find((r) => r.mode === mode) ?? null;
  const sig = pictureSignature("renovate", lines);
  const exact = [...here].reverse().find((r) => r.mode === "renovate" && r.signature === sig) ?? null;
  const renovateRef = exact ?? latest("renovate");
  const stageRef = latest("stage");
  const canSend = !!photoUrl || !!stored;
  const nothingToDraw = lines.length === 0;

  async function make(mode: PictureMode) {
    setError(null);
    setBusy(mode);
    try {
      const body: Record<string, unknown> = { roomKind: kind, roomLabel: room, mode, lines: mode === "renovate" ? lines : [] };
      if (kit.dealId) body.dealId = kit.dealId;
      if (photoUrl) {
        try {
          body.photo = await photoToSend(photoUrl);
        } catch (err) {
          setError(
            photoFrom !== "own" && err instanceof PhotoUnavailable
              ? `${photoFrom === "listing" ? "The listing's site" : "The site at your link"} did not give this photo just now. Try again in a minute, or add your own photo of the room.`
              : photoFrom === "own"
                ? "This photo could not be read in your browser. Use a JPEG or PNG photo of the room."
                : "The photo could not be read just now. Try again in a minute, or add your own photo of the room.",
          );
          return;
        }
        body.photoFrom = photoFrom ?? "own";
        if (photoKey) body.photoKey = photoKey;
      } else if (stored) {
        body.from = stored.id;
        body.photoFrom = stored.photo ?? "own";
        if (stored.photoKey) body.photoKey = stored.photoKey;
      }
      const res = await fetch("/api/v1/pictures", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const json = (await res.json().catch(() => null)) as { picture?: PictureRef; allowance?: PictureAllowance | null; error?: string } | null;
      if (json?.allowance) kit.setAllowance(json.allowance);
      if (!res.ok || !json?.picture) {
        setError(json?.error ?? "The picture could not be made just now. Try again in a minute.");
        return;
      }
      kit.add(json.picture);
      setLost(false);
      setView(mode);
    } catch {
      setError("The picture could not be made just now. Check the connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  function show(mode: PictureMode) {
    setLost(false);
    const have = mode === "stage" ? stageRef : exact;
    if (have) setView(mode);
    else void make(mode);
  }

  function missing(id: string) {
    setGone((g) => (g.includes(id) ? g : [...g, id]));
    setLost(true);
    setView("photo");
  }

  const shownRef = view === "stage" ? stageRef : view === "renovate" ? renovateRef : null;
  return (
    <div className="space-y-3" data-room-picture={room}>
      {shownRef ? (
        <BeforeAfter key={shownRef.id} before={fileUrl(shownRef.id, "source")} after={fileUrl(shownRef.id, "after")} label={shownRef.mode === "stage" ? "AI concept · virtually staged" : "AI concept"} beforeLabel={BEFORE_WORD[shownRef.photo ?? "own"]} onMissing={() => missing(shownRef.id)} />
      ) : (
        photo
      )}
      {lost && (
        <p className="rounded-md bg-ink-100 px-3 py-2 text-xs text-ink-700" role="status" data-picture-gone>
          This picture is no longer kept: pictures made on a result that was not saved are deleted once they are over {KEEP_UNSAVED_DAYS} days old.{canSend ? " Make it again with the buttons below." : ""}
        </p>
      )}
      {shownRef && (
        <div className="space-y-1 text-xs text-ink-500" data-picture-about>
          <p>
            {shownRef.mode === "stage" ? "Staged for listing photos, nothing renovated." : <>Shows: {shownRef.work}.</>} An AI concept of a possible look, not the house&apos;s condition, hidden problems or its value.
            {shownRef.mode === "stage" ? " Say it is virtually staged wherever you use it, as many listing rules require." : ""}
          </p>
          {view === "renovate" && !exact && (
            <p className="text-[#8a4b0f]" data-picture-stale>
              Made for an earlier choice of work. Your plan for this room has changed since.
            </p>
          )}
          <p className="flex flex-wrap gap-x-4 gap-y-1 print:hidden">
            <a href={`${fileUrl(shownRef.id, "after")}?download=1`} className="font-semibold text-ink-950 underline" data-picture-download>
              Download the picture
            </a>
            <button type="button" onClick={() => setView("photo")} className="font-semibold text-ink-950 underline">
              Back to the photo
            </button>
          </p>
        </div>
      )}
      {kit.enabled ? (
        canSend ? (
          <div className="space-y-2 print:hidden" data-picture-controls>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => (view === "renovate" && !exact ? make("renovate") : show("renovate"))}
                disabled={busy !== null || nothingToDraw}
                className="btn-primary text-sm"
                data-picture-make="renovate"
              >
                <Icon name="sparkle" className="h-4 w-4" />
                {view === "renovate" && !exact ? "Make it for this plan" : exact ? "Show the after picture" : "Show the after picture"}
              </button>
              <button type="button" onClick={() => show("stage")} disabled={busy !== null} className="btn-secondary text-sm" data-picture-make="stage">
                Stage this room
              </button>
            </div>
            {nothingToDraw && <p className="text-xs text-ink-500">Your plan does no work this room&apos;s photo would show. Choose Refresh or Replace for one of its lines to see it after.</p>}
            {busy && (
              <p className="text-xs font-semibold text-ink-700" role="status" data-picture-busy>
                Drawing the {busy === "stage" ? "staged room" : "room after the work"} from your photo… usually 10 to 30 seconds.
              </p>
            )}
            {error && (
              <p className="rounded-md bg-[#fbe3de] px-3 py-2 text-xs text-[#9d382b]" role="alert" data-picture-error>
                {error}
              </p>
            )}
            <p className="text-xs text-ink-500" data-picture-allowance>
              {allowanceWords(kit.allowance)} Each picture is drawn by AI from the room&apos;s photo; it is a concept, not a promise of the result.
            </p>
            {photoFrom && photoFrom !== "own" && !shownRef && (
              <p className="text-xs text-ink-500" data-picture-listing-note>
                Pictures here are drawn from {photoFrom === "listing" ? "the listing's own photo" : "the photo at your link"}. A copy of it is kept with each picture made from it, for your own evaluation.
              </p>
            )}
            {addPhoto}
          </div>
        ) : (
          <div className="space-y-2 print:hidden">
            <p className="text-xs text-ink-500" data-pictures-no-photo>
              An AI picture is drawn from a photo of the room: the listing&apos;s, or your own. There is none of this room here, so add your own photo of it to picture it.
            </p>
            {addPhoto}
          </div>
        )
      ) : (
        <p className="text-xs text-ink-500 print:hidden" data-pictures-off>
          AI pictures of a room after the work are not set up on this site yet.
        </p>
      )}
    </div>
  );
}
