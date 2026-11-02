-- CreateEnum
CREATE TYPE "GeneratedScriptStatus" AS ENUM ('DRAFT', 'APPROVED');

-- CreateTable
CREATE TABLE "GeneratedScript" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "generationJobId" TEXT NOT NULL,
    "originalPrompt" TEXT NOT NULL,
    "configuration" JSONB NOT NULL,
    "title" TEXT NOT NULL,
    "hook" TEXT NOT NULL,
    "totalDuration" INTEGER NOT NULL,
    "language" TEXT NOT NULL,
    "narration" TEXT NOT NULL,
    "callToAction" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL,
    "hashtags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "provider" TEXT NOT NULL,
    "modelName" TEXT NOT NULL,
    "status" "GeneratedScriptStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GeneratedScript_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScriptScene" (
    "id" TEXT NOT NULL,
    "generatedScriptId" TEXT NOT NULL,
    "sceneNumber" INTEGER NOT NULL,
    "duration" INTEGER NOT NULL,
    "narration" TEXT NOT NULL,
    "visualDescription" TEXT NOT NULL,
    "mood" TEXT NOT NULL,
    "transition" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScriptScene_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GeneratedScript_generationJobId_key" ON "GeneratedScript"("generationJobId");

-- CreateIndex
CREATE INDEX "GeneratedScript_userId_createdAt_idx" ON "GeneratedScript"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "GeneratedScript_projectId_status_createdAt_idx" ON "GeneratedScript"("projectId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ScriptScene_generatedScriptId_sceneNumber_idx" ON "ScriptScene"("generatedScriptId", "sceneNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ScriptScene_generatedScriptId_sceneNumber_key" ON "ScriptScene"("generatedScriptId", "sceneNumber");

-- AddForeignKey
ALTER TABLE "GeneratedScript" ADD CONSTRAINT "GeneratedScript_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeneratedScript" ADD CONSTRAINT "GeneratedScript_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeneratedScript" ADD CONSTRAINT "GeneratedScript_generationJobId_fkey" FOREIGN KEY ("generationJobId") REFERENCES "GenerationJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScriptScene" ADD CONSTRAINT "ScriptScene_generatedScriptId_fkey" FOREIGN KEY ("generatedScriptId") REFERENCES "GeneratedScript"("id") ON DELETE CASCADE ON UPDATE CASCADE;
