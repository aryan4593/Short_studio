-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('QUEUED', 'GENERATING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "GeneratedAsset"
ADD COLUMN     "assetKey" TEXT,
ADD COLUMN     "errorMessage" TEXT,
ADD COLUMN     "generatedScriptId" TEXT,
ADD COLUMN     "generationJobId" TEXT,
ADD COLUMN     "scriptSceneId" TEXT,
ADD COLUMN     "status" "AssetStatus" NOT NULL DEFAULT 'READY',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "userId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "GeneratedAsset_generatedScriptId_assetKey_key" ON "GeneratedAsset"("generatedScriptId", "assetKey");
CREATE INDEX "GeneratedAsset_userId_generatedScriptId_type_idx" ON "GeneratedAsset"("userId", "generatedScriptId", "type");
CREATE INDEX "GeneratedAsset_scriptSceneId_type_idx" ON "GeneratedAsset"("scriptSceneId", "type");
CREATE INDEX "GeneratedAsset_generationJobId_idx" ON "GeneratedAsset"("generationJobId");

-- AddForeignKey
ALTER TABLE "GeneratedAsset" ADD CONSTRAINT "GeneratedAsset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GeneratedAsset" ADD CONSTRAINT "GeneratedAsset_generatedScriptId_fkey" FOREIGN KEY ("generatedScriptId") REFERENCES "GeneratedScript"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GeneratedAsset" ADD CONSTRAINT "GeneratedAsset_scriptSceneId_fkey" FOREIGN KEY ("scriptSceneId") REFERENCES "ScriptScene"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GeneratedAsset" ADD CONSTRAINT "GeneratedAsset_generationJobId_fkey" FOREIGN KEY ("generationJobId") REFERENCES "GenerationJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
