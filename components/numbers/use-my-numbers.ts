"use client";

import { useEffect, useState } from "react";
import type { MoneyTerms } from "@/lib/engine/money";

export interface MyNumbers {
  money: MoneyTerms;
  /** False: the person saved none, and these are the typical ones. */
  saved: boolean;
}

let asked: Promise<MyNumbers | null> | null = null;

/** The person's own numbers, read once a page (GET /api/v1/numbers). Null when they cannot be read: nothing then offers them. */
function ask(): Promise<MyNumbers | null> {
  asked ??= fetch("/api/v1/numbers", { headers: { accept: "application/json" } })
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as Partial<MyNumbers>;
      return data && data.money && typeof data.saved === "boolean" ? { money: data.money, saved: data.saved } : null;
    })
    .catch(() => null);
  return asked;
}

/** After a save: the next reader asks again. */
export function forgetMyNumbers(): void {
  asked = null;
}

/** The person's current numbers, or null while they are being read (or cannot be). */
export function useMyNumbers(): MyNumbers | null {
  const [mine, setMine] = useState<MyNumbers | null>(null);
  useEffect(() => {
    let on = true;
    void ask().then((m) => {
      if (on) setMine(m);
    });
    return () => {
      on = false;
    };
  }, []);
  return mine;
}
