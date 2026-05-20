import 'dotenv/config';
import express from 'express';
import cors from 'cors';

const app = express();
const PORT = process.env.PORT || 3000;

// ===================== CORS =====================
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    // Allow no-origin (curl, Postman, mobile apps, same-origin)
    // and any origin if ALLOWED_ORIGINS is not configured.
    // If configured, only allow whitelisted origins.
    if (!origin || ALLOWED_ORIGINS.length === 0 || ALLOWED_ORIGINS.includes(origin)) {
      return cb(null, true);
    }
    cb(new Error(`Origin ${origin} not allowed by CORS`));
  },
  credentials: true
}));

app.use(express.json());

// ===================== API SECRET GUARD =====================
// Rejects any request that doesn't include the shared secret header.
function requireSecret(req, res, next) {
  const secret = process.env.API_SECRET;
  const provided = req.headers['x-api-secret'];
  if (provided !== secret) {
    return res.status(401).json({ error: 'Unauthorised' });
  }
  next();
}

// ===================== HEALTH CHECK =====================
app.get('/health', (req, res) => res.json({ ok: true, ts: Date.now() }));

// ===================== AI PROXY =====================
app.post('/api/chat', requireSecret, async (req, res) => {
  const { prompt, systemPrompt } = req.body;

  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: '`prompt` (string) is required' });
  }

  const messages = [];
  if (systemPrompt && typeof systemPrompt === 'string') {
    messages.push({ role: 'system', content: systemPrompt });
  }
  messages.push({ role: 'user', content: prompt });

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: process.env.AI_MODEL || 'gpt-4o',
        max_tokens: 1000,
        messages
      })
    });

    const data = await response.json();

    if (data.error) {
      console.error('OpenAI error:', data.error);
      return res.status(502).json({ error: data.error.message || 'OpenAI error' });
    }

    const text = data.choices?.[0]?.message?.content || '';
    res.json({ text });

  } catch (err) {
    console.error('Proxy fetch error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ===================== ERROR HANDLER =====================
// Catches CORS rejections and any other thrown errors,
// returning clean JSON instead of Express' default HTML.
app.use((err, req, res, next) => {
  console.error('Express error:', err.message);
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error'
  });
});

// ===================== START =====================
app.listen(PORT, () => {
  console.log(`CareerOS backend running on port ${PORT}`);
  console.log(`API secret: ${process.env.API_SECRET ? 'configured ✓' : 'NOT SET — add API_SECRET to .env'}`);
  console.log(`OpenAI key: ${process.env.OPENAI_API_KEY ? 'configured ✓' : 'NOT SET — add OPENAI_API_KEY to .env'}`);
  console.log(`CORS origins: ${ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS.join(', ') : 'ALL (no whitelist set)'}`);
});