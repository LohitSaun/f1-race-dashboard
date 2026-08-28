-- CreateEnum
CREATE TYPE "SessionType" AS ENUM ('FP1', 'FP2', 'FP3', 'QUALIFYING', 'SPRINT_QUALIFYING', 'SPRINT', 'RACE');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('SCHEDULED', 'LIVE', 'COMPLETED');

-- CreateEnum
CREATE TYPE "TyreCompound" AS ENUM ('SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET', 'UNKNOWN');

-- CreateTable
CREATE TABLE "RaceWeekend" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "round" INTEGER NOT NULL,
    "circuitName" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "location" TEXT,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "meetingKey" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RaceWeekend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "raceWeekendId" TEXT NOT NULL,
    "type" "SessionType" NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "startTime" TIMESTAMP(3),
    "endTime" TIMESTAMP(3),
    "openf1SessionKey" INTEGER,
    "lastPolledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Driver" (
    "id" TEXT NOT NULL,
    "driverNumber" INTEGER NOT NULL,
    "fullName" TEXT NOT NULL,
    "broadcastName" TEXT,
    "teamName" TEXT NOT NULL,
    "teamColor" TEXT,
    "headshotUrl" TEXT,
    "countryCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Driver_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lap" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "lapNumber" INTEGER NOT NULL,
    "lapTime" DOUBLE PRECISION,
    "sector1Time" DOUBLE PRECISION,
    "sector2Time" DOUBLE PRECISION,
    "sector3Time" DOUBLE PRECISION,
    "position" INTEGER,
    "isPitLap" BOOLEAN NOT NULL DEFAULT false,
    "isPersonalBest" BOOLEAN NOT NULL DEFAULT false,
    "compound" "TyreCompound",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TyreStint" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "stintNumber" INTEGER NOT NULL,
    "compound" "TyreCompound" NOT NULL,
    "lapStart" INTEGER NOT NULL,
    "lapEnd" INTEGER,
    "tyreAgeAtStart" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TyreStint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Telemetry" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "lapNumber" INTEGER NOT NULL,
    "points" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Telemetry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AISummary" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "keyInsights" JSONB NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AISummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_SessionDrivers" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_SessionDrivers_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "RaceWeekend_meetingKey_key" ON "RaceWeekend"("meetingKey");

-- CreateIndex
CREATE INDEX "RaceWeekend_year_idx" ON "RaceWeekend"("year");

-- CreateIndex
CREATE UNIQUE INDEX "RaceWeekend_year_round_key" ON "RaceWeekend"("year", "round");

-- CreateIndex
CREATE UNIQUE INDEX "Session_openf1SessionKey_key" ON "Session"("openf1SessionKey");

-- CreateIndex
CREATE INDEX "Session_status_idx" ON "Session"("status");

-- CreateIndex
CREATE INDEX "Session_openf1SessionKey_idx" ON "Session"("openf1SessionKey");

-- CreateIndex
CREATE UNIQUE INDEX "Session_raceWeekendId_type_key" ON "Session"("raceWeekendId", "type");

-- CreateIndex
CREATE INDEX "Driver_driverNumber_idx" ON "Driver"("driverNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Driver_driverNumber_teamName_key" ON "Driver"("driverNumber", "teamName");

-- CreateIndex
CREATE INDEX "Lap_sessionId_driverId_idx" ON "Lap"("sessionId", "driverId");

-- CreateIndex
CREATE INDEX "Lap_sessionId_lapNumber_idx" ON "Lap"("sessionId", "lapNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Lap_sessionId_driverId_lapNumber_key" ON "Lap"("sessionId", "driverId", "lapNumber");

-- CreateIndex
CREATE INDEX "TyreStint_sessionId_driverId_idx" ON "TyreStint"("sessionId", "driverId");

-- CreateIndex
CREATE UNIQUE INDEX "TyreStint_sessionId_driverId_stintNumber_key" ON "TyreStint"("sessionId", "driverId", "stintNumber");

-- CreateIndex
CREATE INDEX "Telemetry_sessionId_driverId_lapNumber_idx" ON "Telemetry"("sessionId", "driverId", "lapNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Telemetry_sessionId_driverId_lapNumber_key" ON "Telemetry"("sessionId", "driverId", "lapNumber");

-- CreateIndex
CREATE UNIQUE INDEX "AISummary_sessionId_key" ON "AISummary"("sessionId");

-- CreateIndex
CREATE INDEX "_SessionDrivers_B_index" ON "_SessionDrivers"("B");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_raceWeekendId_fkey" FOREIGN KEY ("raceWeekendId") REFERENCES "RaceWeekend"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lap" ADD CONSTRAINT "Lap_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lap" ADD CONSTRAINT "Lap_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TyreStint" ADD CONSTRAINT "TyreStint_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TyreStint" ADD CONSTRAINT "TyreStint_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Telemetry" ADD CONSTRAINT "Telemetry_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Telemetry" ADD CONSTRAINT "Telemetry_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AISummary" ADD CONSTRAINT "AISummary_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_SessionDrivers" ADD CONSTRAINT "_SessionDrivers_A_fkey" FOREIGN KEY ("A") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_SessionDrivers" ADD CONSTRAINT "_SessionDrivers_B_fkey" FOREIGN KEY ("B") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
