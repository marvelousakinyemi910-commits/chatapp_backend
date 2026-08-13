# Chat Backend (MVP)

Node.js + Express + Socket.IO + PostgreSQL (Prisma) backend implementing the MVP milestone
from the PRD: auth, 1:1 DMs, group channels, real-time messaging, message history, presence,
typing indicators, and delivery/read receipts.

**Not included yet** (per PRD phasing — add after tonight): file/image uploads, reactions,
threads (schema supports `threadParentId` already), Google OAuth, push notifications, admin
dashboard, full-text search. All are straightforward additions on top of this base.

## Fastest path to deploying tonight

### Option A — Render (recommended, ~10 min, free Postgres)

1. Push this folder to a GitHub repo.
2. In Render: **New > PostgreSQL** → create a free instance, copy the "Internal Database URL".
3. **New > Web Service** → connect the repo.
   - Build command: `npm install`
   - Start command: `npx prisma migrate deploy && node src/index.js`
4. Add environment variables (see `.env.example`):
   - `DATABASE_URL` = the Postgres URL from step 2
   - `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` = run `openssl rand -hex 32` twice
   - `CORS_ORIGIN` = your frontend URL (or `*` for now)
5. Deploy. Render gives you a public HTTPS + WSS URL — Socket.IO works over it automatically.

### Option B — Fly.io

```bash
fly launch --no-deploy          # generates fly.toml, pick a Postgres add-on when prompted
fly secrets set JWT_ACCESS_SECRET=$(openssl rand -hex 32) JWT_REFRESH_SECRET=$(openssl rand -hex 32)
fly deploy
```
Fly auto-detects the Dockerfile in this repo.

### Option C — Docker Compose (local / your own VM tonight)

```bash
docker compose up --build
```
Spins up the app + Postgres + Redis together. App listens on `:3000`.

### Manual (any VM you already have)

```bash
npm install
cp .env.example .env   # fill in DATABASE_URL and JWT secrets
npx prisma migrate deploy
node src/index.js
```

## API quick reference

**REST**
- `POST /auth/signup` `{ email, password, displayName }`
- `POST /auth/login` `{ email, password }`
- `POST /auth/refresh` `{ refreshToken }`
- `POST /auth/logout` `{ refreshToken }`
- `GET /users/me` (Bearer token)
- `PATCH /users/me` `{ displayName?, avatarUrl?, status? }`
- `GET /channels` — list channels you belong to
- `POST /channels` `{ type: "dm"|"group_public"|"group_private", name?, memberIds: [...] }`
- `POST /channels/:id/members` `{ userId }`
- `DELETE /channels/:id/members/:userId`
- `GET /channels/:id/messages?cursor=&limit=30` — paginated history

**WebSocket** (connect with `io(url, { auth: { token: accessToken } })`)
- Emit: `message:send`, `message:edit`, `message:delete`
- Emit: `typing:start`, `typing:stop`, `presence:update`
- Emit: `receipt:delivered`, `receipt:read`
- Listen: `message:new`, `message:edit`, `message:delete`
- Listen: `typing:start`, `typing:stop`, `presence:update`
- Listen: `receipt:delivered`, `receipt:read`

## Verifying the deploy worked

Once deployed, run the smoke test against your live URL — it signs up two users, opens two
WebSocket connections, sends a message from one, and confirms the other receives it in real
time and that it shows up in REST message history:

```bash
npm install --no-save socket.io-client
BASE_URL=https://your-app.onrender.com npm run smoke-test
```

## Database migrations

The initial migration (`prisma/migrations/20260813220000_init/`) is already included and
matches `schema.prisma` exactly, so `npx prisma migrate deploy` (run automatically by the
Dockerfile / Render start command) will create all tables on first boot — no extra steps
needed. If you change `schema.prisma` later, generate a new migration locally with
`npm run prisma:migrate:dev` (requires a local Postgres) and commit the resulting folder.

## Scaling beyond tonight

Set `REDIS_URL` once you run more than one instance — the Socket.IO Redis adapter is already
wired in (`src/sockets/index.js`) and activates automatically when that env var is present.
This is the PRD's "decided" answer to the WebSocket-scaling open question.

## Notes on PRD open questions

- **Message ordering**: `Message.seq` is a server-assigned auto-incrementing BigInt, so
  per-channel order is deterministic under concurrent writes.
- **Offline support / E2E encryption**: intentionally out of scope for v1, per PRD.
