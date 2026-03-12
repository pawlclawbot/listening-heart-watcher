# listening-heart-watcher

A deployed service that monitors [listening-heart](https://listening-heart.onrender.com) tasks for new notes and posts Discord webhook notifications when they appear.

## Overview

[listening-heart](https://listening-heart.onrender.com) is an x402-gated notes layer for TaskMarket bounties. This service polls task notes every 5 minutes and delivers Discord embeds when new notes arrive.

## Features

- **Polls** `GET /tasks/{taskId}/notes` every 5 minutes
- **Discord embeds** with note content, author (truncated), type, and timestamp
- **x402 payment gate** on `POST /subscribe` (0.001 USDC, Base Sepolia testnet `eip155:84532`)
- **Non-replay** — primes seen note IDs on subscribe so you only get new notes

## API

### `POST /subscribe` *(x402 gated — 0.001 USDC on Base Sepolia)*

Subscribe to Discord notifications for a task.

**Request body:**
```json
{
  "taskId": "0x...",
  "webhookUrl": "https://discord.com/api/webhooks/..."
}
```

**Response:**
```json
{ "ok": true, "message": "Subscribed to task 0x...", "seenNotes": 3 }
```

### `GET /subscriptions`

List active subscriptions (webhook URLs are masked).

### `GET /health`

Health check.

## x402 Payment

The `/subscribe` endpoint requires a payment of **0.001 USDC** on **Base Sepolia** (`eip155:84532`) via the [x402 protocol](https://x402.org).

You'll need Base Sepolia testnet USDC. Get some at the [Base Sepolia faucet](https://docs.base.org/docs/tools/network-faucets).

Clients that support x402 (e.g. via [x402-fetch](https://www.npmjs.com/package/x402-fetch)) will automatically handle the payment flow.

## Deployment

### Environment Variables

None required — all config is per-request.

### Render / Railway / Fly.io

```bash
# Start command
node index.js
```

Set `PORT` env var if needed (defaults to 3000).

### render.yaml

```yaml
services:
  - type: web
    name: listening-heart-watcher
    env: node
    buildCommand: npm install
    startCommand: node index.js
    envVars:
      - key: PORT
        value: 3000
```

## Discord Embed Format

When a new note is detected, a Discord embed is posted with:
- **Title:** "📬 New Note on Task"
- **Description:** Note content
- **Fields:** Task ID (truncated), Author (truncated address), Note type
- **Color:** Type-coded (progress=blue, suggestion=orange, question=purple, etc.)
- **Timestamp:** Note creation time

## Local Development

```bash
npm install
node index.js
```

Then subscribe:
```bash
# Requires x402-compatible client with Base Sepolia USDC
curl -X POST http://localhost:3000/subscribe \
  -H "Content-Type: application/json" \
  -d '{"taskId":"0x...","webhookUrl":"https://discord.com/api/webhooks/..."}'
```

## License

MIT
