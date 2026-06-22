-- AlterTable
ALTER TABLE "BuyerDetectionAnalysis"
ADD COLUMN "intent" TEXT NOT NULL DEFAULT 'general_discussion',
ADD COLUMN "buyerProbability" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "BuyerDetectionCache"
ADD COLUMN "intent" TEXT NOT NULL DEFAULT 'general_discussion',
ADD COLUMN "buyerProbability" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "BuyerDetectionProfile"
ADD COLUMN "bestIntent" TEXT NOT NULL DEFAULT 'general_discussion',
ADD COLUMN "buyerProbability" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "BuyerDetectionAnalysis_workspaceId_intent_leadScore_idx" ON "BuyerDetectionAnalysis"("workspaceId", "intent", "leadScore");

-- CreateIndex
CREATE INDEX "BuyerDetectionProfile_workspaceId_bestIntent_idx" ON "BuyerDetectionProfile"("workspaceId", "bestIntent");
