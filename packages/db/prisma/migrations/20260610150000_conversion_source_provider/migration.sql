-- Track which provider/source a conversion came from (for per-source attribution)
ALTER TABLE "Conversion" ADD COLUMN "sourceProvider" TEXT;
CREATE INDEX "Conversion_sourceProvider_idx" ON "Conversion"("sourceProvider");
