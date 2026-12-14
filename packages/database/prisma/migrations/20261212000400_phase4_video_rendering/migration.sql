-- AlterTable
ALTER TABLE "Video"
ADD COLUMN     "errorMessage" TEXT,
ADD COLUMN     "generatedScriptId" TEXT,
ADD COLUMN     "generationJobId" TEXT,
ADD COLUMN     "mimeType" TEXT,
ADD COLUMN     "sizeBytes" BIGINT,
ADD COLUMN     "userId" TEXT;

-- CreateIndex
CREATE INDEX "Video_userId_generatedScriptId_createdAt_idx" ON "Video"("userId", "generatedScriptId", "createdAt");
CREATE INDEX "Video_generationJobId_idx" ON "Video"("generationJobId");

-- AddForeignKey
ALTER TABLE "Video" ADD CONSTRAINT "Video_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Video" ADD CONSTRAINT "Video_generatedScriptId_fkey" FOREIGN KEY ("generatedScriptId") REFERENCES "GeneratedScript"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Video" ADD CONSTRAINT "Video_generationJobId_fkey" FOREIGN KEY ("generationJobId") REFERENCES "GenerationJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
