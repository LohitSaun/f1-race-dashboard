-- DropIndex
DROP INDEX "RaceWeekend_year_round_key";

-- CreateIndex
CREATE INDEX "RaceWeekend_year_round_idx" ON "RaceWeekend"("year", "round");
