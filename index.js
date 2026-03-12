import express from 'express';
import { paymentMiddleware } from 'x402-express';

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const LISTENING_HEART_BASE = 'https://listening-heart.onrender.com';
const POLL_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

// In-memory store of subscriptions and seen notes
const subscriptions = new Map(); // taskId -> { webhookUrl, seenNoteIds: Set }
const pollIntervals = new Map();

// x402 payment gate: 0.001 USDC on Base Sepolia testnet
const FACILITATOR_URL = 'https://x402.org/facilitator';
const PAYMENT_AMOUNT = '0.001'; // USDC
const CHAIN_ID = 84532; // Base Sepolia

// POST /subscribe — x402 gated, 0.001 USDC on Base Sepolia
app.post(
  '/subscribe',
  paymentMiddleware(FACILITATOR_URL, {
    amount: PAYMENT_AMOUNT,
    asset: 'USDC',
    network: `eip155:${CHAIN_ID}`,
  }),
  (req, res) => {
    const { taskId, webhookUrl } = req.body;

    if (!taskId || !webhookUrl) {
      return res.status(400).json({ error: 'taskId and webhookUrl are required' });
    }

    if (!webhookUrl.startsWith('https://discord.com/api/webhooks/')) {
      return res.status(400).json({ error: 'webhookUrl must be a Discord webhook URL' });
    }

    // Fetch current notes to prime seenNoteIds (don't re-notify existing notes)
    fetchNotes(taskId).then((notes) => {
      const seenNoteIds = new Set((notes || []).map((n) => n.id));
      subscriptions.set(taskId, { webhookUrl, seenNoteIds });
      startPolling(taskId);
      res.json({ ok: true, message: `Subscribed to task ${taskId}`, seenNotes: seenNoteIds.size });
    }).catch(() => {
      subscriptions.set(taskId, { webhookUrl, seenNoteIds: new Set() });
      startPolling(taskId);
      res.json({ ok: true, message: `Subscribed to task ${taskId}` });
    });
  }
);

// GET /subscriptions — list active subscriptions (no payment gate)
app.get('/subscriptions', (req, res) => {
  const subs = [];
  for (const [taskId, { webhookUrl, seenNoteIds }] of subscriptions.entries()) {
    subs.push({ taskId, webhookUrl: maskWebhook(webhookUrl), seenNoteCount: seenNoteIds.size });
  }
  res.json({ ok: true, subscriptions: subs });
});

// GET /health
app.get('/health', (_req, res) => res.json({ ok: true, uptime: process.uptime() }));

// --- Polling logic ---

async function fetchNotes(taskId) {
  const url = `${LISTENING_HEART_BASE}/tasks/${taskId}/notes`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Failed to fetch notes: ${resp.status}`);
  const data = await resp.json();
  return data.notes || [];
}

function startPolling(taskId) {
  if (pollIntervals.has(taskId)) return; // Already polling

  const interval = setInterval(async () => {
    const sub = subscriptions.get(taskId);
    if (!sub) {
      clearInterval(interval);
      pollIntervals.delete(taskId);
      return;
    }

    try {
      const notes = await fetchNotes(taskId);
      const newNotes = notes.filter((n) => !sub.seenNoteIds.has(n.id));

      for (const note of newNotes) {
        sub.seenNoteIds.add(note.id);
        await postDiscordEmbed(sub.webhookUrl, taskId, note);
      }
    } catch (err) {
      console.error(`[poll:${taskId.slice(0, 10)}] Error:`, err.message);
    }
  }, POLL_INTERVAL_MS);

  pollIntervals.set(taskId, interval);
  console.log(`[poll] Started polling for task ${taskId.slice(0, 10)}...`);
}

async function postDiscordEmbed(webhookUrl, taskId, note) {
  const shortAddr = note.author
    ? `${note.author.slice(0, 6)}...${note.author.slice(-4)}`
    : 'unknown';

  const typeColors = {
    progress: 0x6a9aaa,
    suggestion: 0xaa8a6a,
    question: 0xaa6aaa,
    clarification: 0xaaaa6a,
    creator: 0x6aaa6a,
  };
  const color = typeColors[note.type] || 0x888888;

  const embed = {
    title: `📬 New Note on Task`,
    description: note.content || '*(no content)*',
    color,
    fields: [
      { name: 'Task ID', value: `\`${taskId.slice(0, 20)}...\``, inline: true },
      { name: 'Author', value: `\`${shortAddr}\``, inline: true },
      { name: 'Type', value: note.type || 'unknown', inline: true },
    ],
    footer: { text: 'listening-heart watcher' },
    timestamp: note.createdAt || new Date().toISOString(),
  };

  const resp = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ embeds: [embed] }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    console.error(`[discord] Webhook failed: ${resp.status} ${text}`);
  } else {
    console.log(`[discord] Posted note ${note.id} for task ${taskId.slice(0, 10)}`);
  }
}

function maskWebhook(url) {
  // Show only the start for privacy
  return url.slice(0, 50) + '...';
}

app.listen(PORT, () => {
  console.log(`listening-heart-watcher running on port ${PORT}`);
});
