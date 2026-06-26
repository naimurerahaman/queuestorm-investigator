# RUNBOOK — QueueStorm Investigator

Copy-paste steps to run, containerize, and deploy the service. No secrets or API keys are required (the service is fully rule-based).

## Requirements
- Node.js 20+ (for local run) **or** Docker (for container run).

## 1. Run locally (Node)

```bash
npm install
npm start
# -> QueueStorm Investigator listening on 0.0.0.0:8000
```

Verify both endpoints:

```bash
curl http://localhost:8000/health
# {"status":"ok"}

curl -X POST http://localhost:8000/analyze-ticket \
  -H "Content-Type: application/json" \
  -d '{"ticket_id":"TKT-001","complaint":"I sent 5000 taka to a wrong number around 2pm today.","transaction_history":[{"transaction_id":"TXN-9101","timestamp":"2026-04-14T14:08:22Z","type":"transfer","amount":5000,"counterparty":"+8801719876543","status":"completed"}]}'
```

Change the port with an env var:

```bash
PORT=3000 npm start          # macOS/Linux
$env:PORT=3000; npm start    # Windows PowerShell
```

## 2. Run the tests

```bash
npm test
# 33 tests: 10 official sample cases + safety/injection + malformed/reliability
```

## 3. Run with Docker

```bash
docker build -t queuestorm-team .
docker run -p 8000:8000 queuestorm-team
# optional: docker run -p 8000:8000 --env-file judging.env queuestorm-team
```

Then run the same `curl` checks against `http://localhost:8000`.

- Image base: `node:20-alpine` (≈150MB, no GPU, no model downloads).
- The container binds `0.0.0.0` and reads `PORT` (default 8000).

## 4. Deploy to Render (live URL)

1. Push this repo to GitHub.
2. Render → **New → Web Service** → connect the repo.
3. Environment: **Docker** (Render auto-detects the `Dockerfile`).
4. No environment variables are required. (Render injects `PORT`; the app honors it.)
5. Deploy. The public URL exposes:
   - `GET  https://<your-service>.onrender.com/health`
   - `POST https://<your-service>.onrender.com/analyze-ticket`
6. Confirm `/health` returns `{"status":"ok"}` from an external network, and that it answers within 60s of a cold start.

## 5. Deploy on a plain VM / Poridhi Lab / EC2

```bash
git clone <repo-url> && cd <repo>
npm ci --omit=dev
PORT=8000 node src/server.js   # bind 0.0.0.0 is built in
```

Expose port 8000 via the platform URL / public IP / reverse proxy, then test `/health` and `/analyze-ticket` from outside the box.

## Troubleshooting
- **404 on an endpoint:** confirm exact paths `/health` and `/analyze-ticket`.
- **Port in use:** set a different `PORT`.
- **Docker reachable locally but not for judges:** ensure the host maps the port and the platform exposes it publicly with no login.
