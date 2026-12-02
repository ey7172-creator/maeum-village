// Vercel serverless function: the page sends villager prompts here, and this calls Gemini with the
// secret key (set GEMINI_API_KEY in Vercel → Settings → Environment Variables). The key never reaches the browser.
// Google retires model names over time, so try a few in order; GEMINI_MODEL in Vercel can put another one first.
const MODELS = [process.env.GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-flash-latest'].filter(Boolean);
const MAX_CHARS = 6000; // prompts in the game are well under this; keeps the endpoint from being used as a free chatbot

async function generate(model, key, contents, json){
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents, generationConfig: { temperature: 0.8, maxOutputTokens: 2048, ...(json ? { responseMimeType: 'application/json' } : {}) } }),
  });
  const data = await r.json().catch(() => ({}));
  const text = ((data.candidates || [])[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').trim();
  return { ok: r.ok && !!text, status: r.status, text, error: (data.error && data.error.message) || (r.ok ? 'empty reply' : 'gemini error') };
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: 'GEMINI_API_KEY is not set' });

  const { messages, json } = req.body || {};
  if (!Array.isArray(messages) || !messages.length || messages.length > 12) return res.status(400).json({ error: 'bad messages' });
  const total = messages.reduce((n, m) => n + String((m && m.content) || '').length, 0);
  if (total > MAX_CHARS) return res.status(413).json({ error: 'too long' });

  const contents = messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content) }] }));
  let last = null;
  for (const model of MODELS){
    try {
      last = await generate(model, key, contents, json);
      if (last.ok) return res.status(200).json({ text: last.text });
      // a bad key or a blocked request won't be fixed by another model; a retired/unknown model will
      if (last.status === 401 || last.status === 403 || last.status === 429 || /API key/i.test(last.error)) break;
    } catch (e){
      last = { error: 'gemini unreachable' };
    }
  }
  return res.status(502).json({ error: last ? last.error : 'gemini error' });
};
