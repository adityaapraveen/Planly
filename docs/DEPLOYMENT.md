# Deploy Planly with Vercel

## Vercel frontend and Express function

Use the repository root. `vercel.json` builds both packages and sends API requests to `api/index.mjs`. Keep `.vercelignore` in place. Never upload local drawing data, environment files or a database dump. Deploy with the CLI from a checkout without sensitive files and verify that the linked project is correct.

With no database, the API supports `POST /api/studio/preview` and `POST /api/studio/drawing.dxf`. Send JSON such as `{"prompt":"2 bedrooms and 1 bathroom on a 12 x 15 m plot"}`. The first returns geometry and quality findings. The second returns R2000 CAD linework in millimetres. Neither creates an account record or calls an AI provider. Local generation keeps the brief on the user's device. Server mode sends it to Vercel.

To enable accounts, projects, PDF review and AI, configure only the intended production environment.

1. Connect a new PostgreSQL database through Vercel. Set `DATABASE_URL` to its pooled connection and `DATABASE_URL_UNPOOLED` to its direct migration connection. Never share production storage with PR previews.
2. Set independent, random `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` and `ASSET_SIGNING_SECRET` values (at least 32 characters each). Set `OPENROUTER_API_KEY` and a currently available text and vision model ending in `:free` as `OPENROUTER_MODEL`. Use sensitive environment variables for credentials, never client-side variables.
3. Run `vercel deploy --prod`. The build generates Prisma and applies pending migrations to the connected production database. It sets the frontend availability flag and uses same-origin requests. Check `/api/v1/health` for liveness and `/api/v1/health/ready` for database readiness. Expect 503 on readiness when the database is absent.
4. Verify registration, a page refresh, saved plans, an AI job, and private file retrieval. The isolated integration test runs from `backend/` with `node --env-file=.env evals/vercel.smoke.js`. It requires local PostgreSQL with database creation rights and removes its temporary database.

Hosted PDFs are limited to 4 MB and three pages to bound memory, storage and provider calls. PostgreSQL stores the original, overview JPEGs and title crops privately with cascading deletion. Full region grids, embeddings and reranking are disabled on this target. Monitor database size. For larger drawings use object storage and dedicated workers or the Linux setup below.

Each page first goes to OpenRouter for visual review. A transient provider failure or a 25-second timeout triggers a limited AI review of up to 12,000 characters of native PDF text. For pages with fewer than 12 characters, the function runs bundled English Tesseract OCR on the overview JPEG. Only extracted text goes to the text model. Findings must cite an exact passage. Unreadable pages and invalid responses fail the review.

The report identifies pages that received text-only review. Partial reviews have a null score and cannot resolve previous visual findings in revision comparisons. Verify OCR against the source drawing. Use **Run Again** for another visual pass when capacity returns.

The function uses [Vercel waitUntil](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#waituntil) with a 300-second execution budget. Jobs are claimed in PostgreSQL. A later status check or retry expires stale work after 330 seconds. See [Vercel function limits](https://vercel.com/docs/functions/limitations). Per-instance rate limits supplement account quotas. Before broad public use, enforce shared limits and monitor free-model availability.

## Alternative deployment with a persistent Linux API

The following steps are for the separate Docker API only. Do not run the proxy configuration script for the built-in Vercel function.

## 1. Prepare the backend

On a Linux server with Docker Compose and a public domain:

```sh
cp .env.deploy.example .env.deploy
```

Replace every placeholder. Set `API_DOMAIN` to the backend hostname and point its DNS to the server. Allow inbound TCP 80 and 443. Set `CLIENT_URL` to the exact Vercel production origin. Generate separate random access, refresh and asset-signing secrets (for example, `openssl rand -hex 32`). Use a random hex database password and put the same value in `POSTGRES_PASSWORD` and `DATABASE_URL`. Never commit `.env.deploy`.

Choose a currently supported provider model with text and vision support for the existing drawing-analysis features. OpenRouter settings are in the example; for OpenAI set `AI_PROVIDER=openai`, `OPENAI_API_KEY` and `OPENAI_MODEL`. Embeddings and reranking are optional and disabled in the deployment example; configure their models/keys before enabling them. Provider access can incur charges. AI plan generation allows ten attempts per account per UTC day and one outstanding job per account.

```sh
docker compose --env-file .env.deploy -f deploy/compose.yaml config --quiet
docker compose --env-file .env.deploy -f deploy/compose.yaml up -d --build
docker compose --env-file .env.deploy -f deploy/compose.yaml ps
curl --fail https://api.your-domain.com/api/v1/health/ready
```

Caddy obtains HTTPS certificates. The backend waits for PostgreSQL readiness, applies additive Prisma migrations, and runs as a non-root user. Database, uploads and certificates use named volumes. `/api/v1/health/ready` checks database connectivity and the generated-plan table; `/api/v1/health` is liveness only.

## 2. Configure and deploy the frontend

```sh
node scripts/configure-vercel.mjs https://api.your-domain.com
```

When switching to an external API, set the Vercel build command in `vercel.json` to `npm --prefix client run build` and remove the built-in function and its configuration. Use the repository root so the client can import `shared/`.

Set **`VITE_API_URL` to an empty string** in Vercel so requests use `/api` on the current origin, and set **`VITE_BACKEND_AVAILABLE=true`** after the backend is connected. Do not copy the local client `.env` or add provider/database/JWT secrets as `VITE_*` variables. Redeploy after environment changes.

After deployment, register/sign in, refresh the page to check the refresh cookie, generate a local account plan, reopen it after navigation, download DXF/CSV, then submit one AI plan. Navigate away while it runs and reopen the completed job from Generated plans. Upload a small fictional PDF to verify OCR/rendering and signed assets. A local build or container build does not prove this public-domain flow.

## Operations and limits

- Run **one API instance**. Both drawing and plan queues are in-process, backed by database state. Completed plans persist; pending plans resume after restart. Interrupted AI plan jobs become failed with a retry message to avoid silently charging a second provider call. Multiple replicas require a dedicated queue/worker design first.
- Back up PostgreSQL and the uploads volume together. Test restoration. Do not run `docker compose down -v` on a populated deployment. Take a database backup before upgrades and inspect migration changes.
- Inspect logs with `docker compose --env-file .env.deploy -f deploy/compose.yaml logs --tail=100 api`. Never post secrets or drawing contents in public logs. Plan storage errors include job IDs for diagnosis. Existing rate limits are per-process, so horizontal scaling needs shared limits.
- `TRUST_PROXY_HOPS=2` assumes the provided Vercel → Caddy → API path. The API and database are not directly published. Reassess this setting if the proxy topology changes. Restrict the backend domain to intended clients when adding paid public access; CORS alone does not stop API abuse.
- Account history is durable and paginated; demo/browser-only history remains local. Clear starts a fresh draft without deleting prior plans. Plans are residential concepts with a rectangular envelope and two-column corridor topology. Quality targets are product defaults, not local building regulations; DXF is editable 2D linework, not certified construction drawings or BIM.
- Recheck both package lockfiles with `npm audit` before upgrades and run the isolated migration test when changing Prisma or its dependency overrides.

## Verification commands

```sh
npm --prefix backend test
npm --prefix client run lint
VITE_API_URL='' npm --prefix client run build
cd backend
node evals/plan-api.smoke.js
```

The API smoke script requires a local database. It creates two fictional users, verifies isolation, favourites, pagination and job outcomes with a stubbed provider, then removes its own fixtures. It does not validate the live provider or a deployed system.

References: [Vercel rewrites](https://vercel.com/docs/routing/rewrites), [external-origin timeout](https://vercel.com/docs/errors/router_external_target_error), [Compose startup order](https://docs.docker.com/compose/how-tos/startup-order), [Caddy HTTPS reverse proxy](https://caddyserver.com/docs/caddyfile/patterns).
