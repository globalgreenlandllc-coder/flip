"use client";

import { createContext, createElement, useContext } from "react";
import type { MoneyTerms } from "@/lib/engine/money";

export interface MyNumbers {
  money: MoneyTerms;
  /** False: the person saved none, and these are the typical ones. */
  saved: boolean;
}

const Mine = createContext<MyNumbers | null>(null);

/**
 * The person's numbers as the page's server read them (lib/numbers/store.ts numbersOf), for the screens under it that
 * offer them (Deal Studio's "Work it again"). Read with the page, so nothing on the screen asks the server for them.
 */
export function MyNumbersProvider({ mine, children }: { mine: MyNumbers | null; children: React.ReactNode }) {
  return createElement(Mine.Provider, { value: mine }, children);
}

/** The person's current numbers, or null where the page did not read them: nothing then offers them. */
export function useMyNumbers(): MyNumbers | null {
  return useContext(Mine);
}
