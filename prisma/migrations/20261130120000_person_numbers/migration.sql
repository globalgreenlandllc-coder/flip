-- "My numbers" (2026-11-30): one row a person, their own lender, closing and holding numbers as a JSON document.
-- A new table only: nothing existing is altered or dropped, so it is safe to exist before the code that reads it.
-- CreateTable
CREATE TABLE "PersonNumbers" (
    "userId" TEXT NOT NULL,
    "data" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonNumbers_pkey" PRIMARY KEY ("userId")
);
