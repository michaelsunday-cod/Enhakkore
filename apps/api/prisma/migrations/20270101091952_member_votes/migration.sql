-- AlterTable
ALTER TABLE "VotingCampaign" ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "closeNoticeAt" TIMESTAMP(3),
ADD COLUMN     "kind" TEXT,
ADD COLUMN     "origin" TEXT NOT NULL DEFAULT 'STAFF',
ADD COLUMN     "votesChangeable" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "VotingCandidate" ADD COLUMN     "memberId" TEXT;

-- AlterTable
ALTER TABLE "Vote" ADD COLUMN     "changedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "VotingCampaign_createdById_idx" ON "VotingCampaign"("createdById");

-- CreateIndex
CREATE INDEX "VotingCandidate_memberId_idx" ON "VotingCandidate"("memberId");
