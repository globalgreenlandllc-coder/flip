-- A person's three setups in Find deals (2026-12-02): what the form is filled in with, kept on the account so it is
-- there tomorrow and on a phone. Nothing existing is changed.

-- CreateTable
CREATE TABLE "FinderSetups" (
    "userId" TEXT NOT NULL,
    "data" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinderSetups_pkey" PRIMARY KEY ("userId")
);
