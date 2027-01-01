-- A person's choice to categorize a payee's transactions as soon as they pick
-- the category, rather than confirm it first. On for everyone at first.
ALTER TABLE "user" ADD COLUMN "financeCategorizesAtOnce" INTEGER NOT NULL
  DEFAULT 1 CHECK ("financeCategorizesAtOnce" IN (0, 1));
