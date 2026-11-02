-- CreateEnum
CREATE TYPE "VisualCompositionStatus" AS ENUM ('QUEUED', 'GENERATING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "VisualComposition" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "generatedScriptId" TEXT NOT NULL,
    "scriptSceneId" TEXT NOT NULL,
    "generationJobId" TEXT,
    "schemaVersion" TEXT NOT NULL DEFAULT '1.0',
    "templateId" TEXT,
    "status" "VisualCompositionStatus" NOT NULL DEFAULT 'QUEUED',
    "composition" JSONB,
    "generationError" TEXT,
    "generatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VisualComposition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VisualComposition_scriptSceneId_key" ON "VisualComposition"("scriptSceneId");
CREATE INDEX "VisualComposition_userId_generatedScriptId_status_idx" ON "VisualComposition"("userId", "generatedScriptId", "status");
CREATE INDEX "VisualComposition_projectId_updatedAt_idx" ON "VisualComposition"("projectId", "updatedAt");
CREATE INDEX "VisualComposition_generationJobId_idx" ON "VisualComposition"("generationJobId");

-- AddForeignKey
ALTER TABLE "VisualComposition" ADD CONSTRAINT "VisualComposition_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VisualComposition" ADD CONSTRAINT "VisualComposition_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VisualComposition" ADD CONSTRAINT "VisualComposition_generatedScriptId_fkey" FOREIGN KEY ("generatedScriptId") REFERENCES "GeneratedScript"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VisualComposition" ADD CONSTRAINT "VisualComposition_scriptSceneId_fkey" FOREIGN KEY ("scriptSceneId") REFERENCES "ScriptScene"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VisualComposition" ADD CONSTRAINT "VisualComposition_generationJobId_fkey" FOREIGN KEY ("generationJobId") REFERENCES "GenerationJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
