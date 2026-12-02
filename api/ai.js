// Vercel serverless function: the page sends villager prompts here, and this calls Gemini with the
// secret key (set GEMINI_API_KEY in Vercel → Settings → Environment Variables). The key never reaches the browser.
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const MAX_CHARS = 6000; // prompts in the game are well under this; keeps the endpoint from being used as a free chatbot

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: 'GEMINI_API_KEY is not set' });

  const { messages, json } = req.body || {};
  if (!Array.isArray(messages) || !messages.length || messages.length > 12) return res.status(400).json({ error: 'bad messages' });
  const total = messages.reduce((n, m) => n + String((m && m.content) || '').length, 0);
  if (total > MAX_CHARS) return res.status(413).json({ error: 'too long' });

  const contents = messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content) }] }));
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents,
        generationConfig: { temperature: 0.8, maxOutputTokens: 1024, ...(json ? { responseMimeType: 'application/json' } : {}), thinkingConfig: { thinkingBudget: 0 } },
      }),
    });
    const data = await r.json();
    if (!r.ok) return res.status(502).json({ error: (data.error && data.error.message) || 'gemini error' });
    const text = ((data.candidates || [])[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
    if (!text) return res.status(502).json({ error: 'empty reply' });
    return res.status(200).json({ text });
  } catch (e){
    return res.status(502).json({ error: 'gemini unreachable' });
  }
};
