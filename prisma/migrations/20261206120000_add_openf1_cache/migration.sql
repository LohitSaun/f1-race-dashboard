-- CreateTable
CREATE TABLE "OpenF1Cache" (
    "url" TEXT NOT NULL,
    "body" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpenF1Cache_pkey" PRIMARY KEY ("url")
);
