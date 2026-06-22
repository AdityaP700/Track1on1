-- Add FACEBOOK to the PlatformType enum (for Facebook comment-to-DM automations)
ALTER TYPE "PlatformType" ADD VALUE IF NOT EXISTS 'FACEBOOK';
