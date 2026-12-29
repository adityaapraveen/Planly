CREATE TABLE "knowledge_versions" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "documentId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "citation" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "author" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "knowledge_versions_userId_documentId_version_key" ON "knowledge_versions"("userId","documentId","version");
CREATE INDEX "knowledge_versions_userId_createdAt_idx" ON "knowledge_versions"("userId","createdAt");
ALTER TABLE "projects" ADD COLUMN "knowledgeIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
