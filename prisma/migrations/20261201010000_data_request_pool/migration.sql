-- Whose budget a sold-price lookup counts against (lib/data/budget.ts Pool): "customers" or "admins", written when the
-- request is made. Empty on the requests made before: their pool is told by whether the account is an admin's.
ALTER TABLE "DataRequest" ADD COLUMN "pool" TEXT;
