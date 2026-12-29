import { prisma } from '../config/prisma.js'
import { verifyProject } from './project-intelligence.service.js'
import { compareSheets } from './coordination.js'

export async function projectCoordination(userId,projectId) {
  await verifyProject({userId,projectId})
  // Limit text in PostgreSQL rather than materializing full OCR artifacts in a
  // serverless function. The extra character detects an incomplete final line.
  const pages = await prisma.$queryRaw`
    SELECT p."drawingId", d."fileName", p."pageNumber", s."sheetNumber", s."discipline",
           s."revision", s."reviewStatus"::text, p."nativeExtractionStatus"::text, p."ocrStatus"::text,
           left(p."nativeText",40001) AS "nativeText", left(p."ocrText",40001) AS "ocrText",
           count(*) OVER ()::integer AS total
    FROM drawing_pages p JOIN drawings d ON p."drawingId" = d.id
    JOIN projects pr ON d."projectId" = pr.id
    LEFT JOIN sheets s ON s."pageId" = p.id
    WHERE pr.id = ${projectId} AND pr."userId" = ${userId} AND d.status = 'COMPLETED'
      AND NOT EXISTS (
        SELECT 1 FROM drawings newer WHERE newer."revisionOfId" = d.id
          AND newer."projectId" = pr.id AND newer.status = 'COMPLETED'
      )
    ORDER BY d."createdAt" DESC, d.id, p."pageNumber", p.id
    LIMIT 80`
  return {...compareSheets(pages), total:pages[0]?.total ?? 0}
}
