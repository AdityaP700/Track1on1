-- Link a DM campaign to a Zernio comment-to-DM automation (Instagram/Facebook)
ALTER TABLE "DMCampaign" ADD COLUMN "zernioAutomationId" TEXT;
ALTER TABLE "DMCampaign" ADD COLUMN "platformPostId" TEXT;
