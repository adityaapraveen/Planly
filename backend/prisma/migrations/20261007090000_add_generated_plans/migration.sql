CREATE TABLE "generated_plans" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "prompt" TEXT NOT NULL,
  "mode" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "result" JSONB,
  "error" TEXT,
  "starred" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "generated_plans_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "generated_plans_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "generated_plans_userId_createdAt_idx" ON "generated_plans"("userId", "createdAt");
CREATE INDEX "generated_plans_status_idx" ON "generated_plans"("status");
