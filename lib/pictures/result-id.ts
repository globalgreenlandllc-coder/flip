/**
 * The id of one analysis result (2026-11-30): made by the server for each analysis, kept in the deal when the result is
 * saved, sent with each picture asked for on its screen, and kept with the picture. Two houses' kitchens drawn from
 * "upload:1" are told apart by it: a picture is looked for, and added to a deal, only within its own result.
 * No imports: the screen reads it too.
 */
export const RESULT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isResultId = (value: unknown): value is string => typeof value === "string" && RESULT_ID.test(value);
