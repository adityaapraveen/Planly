CREATE TABLE "drawing_assets" (
  "path" TEXT PRIMARY KEY,
  "content" BYTEA NOT NULL,
  "drawingId" TEXT NOT NULL REFERENCES "drawings"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "drawing_assets_drawingId_idx" ON "drawing_assets"("drawingId");
