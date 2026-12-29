CREATE TABLE "site_checks" (
  "id" TEXT PRIMARY KEY,
  "pageId" TEXT NOT NULL REFERENCES "drawing_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "evidence" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "site_checks_pageId_createdAt_idx" ON "site_checks"("pageId","createdAt");
