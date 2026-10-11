# Deploy Planly with Vercel

Vercel hosts the React frontend. A persistent Linux service hosts Express, PostgreSQL, uploads and the AI/PDF/OCR workers. `vercel.json` proxies `/api/*` to that service so the browser uses the frontend origin, including authentication cookies. Provider keys stay on the backend.

This repository does not deploy the backend as a Vercel function. Its background workers and filesystem uploads need a persistent process and disk. Plan generation now returns a saved job immediately; the frontend polls for completion rather than holding a provider request open through Vercel's external-origin timeout.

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

Commit the resulting `vercel.json` change. Import the GitHub repository into Vercel with **Root Directory = repository root**, not `client`, because the client imports `shared/`. The checked-in configuration installs the client, builds it and serves `client/dist`, with SPA routing and an API proxy.

Set **`VITE_API_URL` to an empty string** in Vercel so requests use `/api` on the current origin. Do not copy the local client `.env` or add provider/database/JWT secrets as `VITE_*` variables. Redeploy after environment changes. Replace the placeholder API origin before deploying; the placeholder cannot serve requests.

After deployment, register/sign in, refresh the page to check the refresh cookie, generate a local account plan, reopen it after navigation, download DXF/CSV, then submit one AI plan. Navigate away while it runs and reopen the completed job from Generated plans. Upload a small fictional PDF to verify OCR/rendering and signed assets. A local build or container build does not prove this public-domain flow.

## Operations and limits

- Run **one API instance**. Both drawing and plan queues are in-process, backed by database state. Completed plans persist; pending plans resume after restart. Interrupted AI plan jobs become failed with a retry message to avoid silently charging a second provider call. Multiple replicas require a dedicated queue/worker design first.
- Back up PostgreSQL and the uploads volume together. Test restoration. Do not run `docker compose down -v` on a populated deployment. Take a database backup before upgrades and inspect migration changes.
- Inspect logs with `docker compose --env-file .env.deploy -f deploy/compose.yaml logs --tail=100 api`. Never post secrets or drawing contents in public logs. Plan storage errors include job IDs for diagnosis. Existing rate limits are per-process, so horizontal scaling needs shared limits.
- `TRUST_PROXY_HOPS=2` assumes the provided Vercel → Caddy → API path. The API and database are not directly published. Reassess this setting if the proxy topology changes. Restrict the backend domain to intended clients when adding paid public access; CORS alone does not stop API abuse.
- Account history is durable and paginated; demo/browser-only history remains local. Clear starts a fresh draft without deleting prior plans. Plans are residential concepts with a rectangular envelope and two-column corridor topology. Quality targets are product defaults, not local building regulations; DXF is editable 2D linework, not certified construction drawings or BIM.
- Compatible dependency security updates were applied. The October 7 audit still reports high-severity advisories in Prisma CLI dependencies (`deepmerge-ts`/`mysql2`); npm's proposed automatic fix is a major Prisma downgrade. Resolve these deliberately before treating this setup as fully security-audited. No incompatible downgrade was applied.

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
