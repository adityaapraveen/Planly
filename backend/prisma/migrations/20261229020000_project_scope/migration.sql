CREATE TABLE "project_scopes" (
    "projectId" TEXT PRIMARY KEY REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "version" INTEGER NOT NULL DEFAULT 1,
    "register" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
