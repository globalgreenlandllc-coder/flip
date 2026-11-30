/**
 * "Picture the whole house" (2026-11-30): one button that draws each room that needs work at the plan's level, one
 * after another. Two parts, both pure (the drawing itself is passed in):
 *
 *  - houseList: what the run would draw and what it would not, with why, before anything is spent. The screen shows
 *    that list and what it uses of the month ("4 pictures, you have 9 left") and asks once.
 *  - createHouseRun: the run. It never starts by itself; a second start while one is running does nothing; at most two
 *    pictures are being drawn at a time; it never asks for more pictures than the month had left when it started; and
 *    it stops cleanly at the first picture that is not drawn (the allowance, a refusal by the picture service, an
 *    error): the pictures already being drawn finish, nothing new is started, and every room says what happened to it.
 *
 * The server is the one that enforces the allowance (lib/usage/pictures.ts admitPicture); the run's own count only
 * keeps it from asking for what it already knows will be turned away.
 */

/** A room as the whole-house list sees it. */
export interface HouseRoom {
  /** Names the room on this screen (two rooms may share a label). */
  id: string;
  label: string;
  /** The look the plan is in this room, in words ("Cosmetic", "Full remodel", "Your plan"); null when the plan does no work its photo shows. */
  level: string | null;
  /** A photo of the room can be sent: one on this screen, or the one kept with an earlier picture. */
  hasPhoto: boolean;
  /** The picture for the plan's work on this photo is already made. */
  drawn: boolean;
  /** That picture is being drawn right now (the person asked for it in the room). */
  drawing?: boolean;
  /**
   * The picture service would not draw this room's photo ("refused"), or the photo could not be read ("photo"), earlier
   * on this screen: asking again changes nothing, and three refusals in a day pause a person's pictures.
   */
  blocked?: "refused" | "photo" | null;
  /**
   * Names the picture a run would make of it: the photo and the work. Two rooms with the same (one photo the reading
   * tied to both, and the same work) are one picture, drawn once.
   */
  picture?: string | null;
}

/**
 * Why a room is not drawn by the run. "month": the month's pictures run out before it. "same": another room in the
 * list is the same picture (`as` names it). "drawing": it is being drawn now. "refused" / "photo": see `blocked`.
 */
export type SkipWhy = "no-work" | "no-photo" | "drawn" | "drawing" | "same" | "refused" | "photo" | "month";

export interface HouseList {
  /** The rooms a run would draw, in order. */
  draw: HouseRoom[];
  /** The rooms it would not, with why (`as`: for "same", the room whose picture shows this one too). */
  skip: { room: HouseRoom; why: SkipWhy; as?: string }[];
  /** How many pictures the run uses. */
  uses: number;
  /** Renovation pictures left this month before the run; null when the month's count is not known. */
  left: number | null;
}

/**
 * What a whole-house run would do. `left`: the renovation pictures the person has left this month, less any being
 * drawn right now (null: not known — then every room that can be drawn is listed, and the server turns away what does
 * not fit).
 */
export function houseList(rooms: HouseRoom[], left: number | null): HouseList {
  const draw: HouseRoom[] = [];
  const skip: { room: HouseRoom; why: SkipWhy; as?: string }[] = [];
  const room = left === null ? Number.POSITIVE_INFINITY : Math.max(0, Math.floor(left));
  for (const r of rooms) {
    const twin = r.picture ? draw.find((d) => d.picture === r.picture) : undefined;
    if (!r.level) skip.push({ room: r, why: "no-work" });
    else if (r.drawn) skip.push({ room: r, why: "drawn" });
    else if (r.drawing) skip.push({ room: r, why: "drawing" });
    else if (!r.hasPhoto) skip.push({ room: r, why: "no-photo" });
    else if (r.blocked) skip.push({ room: r, why: r.blocked });
    else if (twin) skip.push({ room: r, why: "same", as: twin.label });
    else if (draw.length >= room) skip.push({ room: r, why: "month" });
    else draw.push(r);
  }
  return { draw, skip, uses: draw.length, left };
}

export type JobState = "waiting" | "drawing" | "done" | "failed" | "not-started";

export interface HouseJob {
  id: string;
  label: string;
  state: JobState;
  /** Why it was not drawn, in the words the screen shows. */
  note?: string;
}

export interface HouseRunState {
  running: boolean;
  jobs: HouseJob[];
  /** Why the run stopped before the end of its list; null when it reached it (or is still going). */
  stopped: "failed" | "by-person" | null;
}

/** What drawing one room came to. `message`: what the screen says when it was not drawn. */
export type JobResult = { ok: true } | { ok: false; message: string };

export interface HouseRun {
  /**
   * Start a run over these rooms. False, and nothing happens, when a run is already going or the list is empty.
   * `left`: the renovation pictures left this month; the run asks for no more than that (null: not known).
   */
  start(rooms: { id: string; label: string }[], left: number | null): boolean;
  /** Start nothing more; the pictures being drawn finish. */
  stop(): void;
  state(): HouseRunState;
}

/** At most this many pictures are drawn at a time, whatever is asked. */
export const HOUSE_RUN_AT_ONCE = 2;

export function createHouseRun(opts: { draw(room: { id: string; label: string }): Promise<JobResult>; onChange?(state: HouseRunState): void; atOnce?: number }): HouseRun {
  const atOnce = Math.min(HOUSE_RUN_AT_ONCE, Math.max(1, Math.floor(opts.atOnce ?? HOUSE_RUN_AT_ONCE)));
  let state: HouseRunState = { running: false, jobs: [], stopped: null };
  const set = (next: HouseRunState) => {
    state = next;
    opts.onChange?.(state);
  };
  const patch = (id: string, change: Partial<HouseJob>) => set({ ...state, jobs: state.jobs.map((j) => (j.id === id ? { ...j, ...change } : j)) });
  // The running list's own "stop"; null when nothing is running.
  let stopNow: (() => void) | null = null;

  function start(rooms: { id: string; label: string }[], left: number | null): boolean {
    if (state.running || rooms.length === 0) return false;
    const budget = left === null ? rooms.length : Math.max(0, Math.min(rooms.length, Math.floor(left)));
    // A room past the month's last picture is never asked for.
    const jobs: HouseJob[] = rooms.map((r, i) => (i < budget ? { id: r.id, label: r.label, state: "waiting" } : { id: r.id, label: r.label, state: "not-started", note: "This month's renovation pictures were used up before it." }));
    if (budget === 0) {
      set({ running: false, jobs, stopped: "failed" });
      return false;
    }
    set({ running: true, jobs, stopped: null });
    let inFlight = 0;
    let halted: "failed" | "by-person" | null = null;
    stopNow = () => {
      if (!state.running || halted) return;
      halted = "by-person";
      pump();
    };
    const finish = () => {
      stopNow = null;
      set({
        running: false,
        stopped: halted,
        jobs: state.jobs.map((j) => (j.state === "waiting" ? { ...j, state: "not-started", note: halted === "by-person" ? "Stopped before it." : "Not started: the run stopped at the picture that was not drawn." } : j)),
      });
    };
    function pump() {
      while (!halted && inFlight < atOnce) {
        const next = state.jobs.find((j) => j.state === "waiting");
        if (!next) break;
        inFlight++;
        patch(next.id, { state: "drawing" });
        void opts
          .draw({ id: next.id, label: next.label })
          .catch((): JobResult => ({ ok: false, message: "The picture could not be made just now." }))
          .then((result) => {
            inFlight--;
            if (result.ok) patch(next.id, { state: "done" });
            else {
              patch(next.id, { state: "failed", note: result.message });
              halted = halted ?? "failed";
            }
            pump();
          });
      }
      if (inFlight === 0 && (halted || !state.jobs.some((j) => j.state === "waiting"))) finish();
    }
    pump();
    return true;
  }

  return { start, stop: () => stopNow?.(), state: () => state };
}

/** A finished run in a sentence: "Drew 3 of 4 pictures." */
export function runSummary(state: HouseRunState): { drawn: number; of: number; notDrawn: HouseJob[] } {
  const drawn = state.jobs.filter((j) => j.state === "done").length;
  return { drawn, of: state.jobs.length, notDrawn: state.jobs.filter((j) => j.state === "failed" || j.state === "not-started") };
}
