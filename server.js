require('dotenv').config();
const express = require('express');
const axios = require('axios');
const path = require('path');

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;
const PS_APP_ID = process.env.PS_APP_ID;
const PS_GATEWAY_URL = process.env.PS_GATEWAY_URL || 'https://apsouth.prompt.security/v1';

// In-memory document store: { id, name, content, chunks[] }
const documents = [];
let nextId = 1;

// Split content into ~500-char overlapping chunks
function chunkContent(content, chunkSize = 500, overlap = 100) {
  const chunks = [];
  let start = 0;
  while (start < content.length) {
    const end = Math.min(start + chunkSize, content.length);
    chunks.push(content.slice(start, end));
    if (end === content.length) break;
    start += chunkSize - overlap;
  }
  return chunks;
}

// Score a chunk against a query using keyword overlap
function scoreChunk(chunk, queryWords) {
  const chunkLower = chunk.toLowerCase();
  return queryWords.reduce((score, word) => {
    return score + (chunkLower.includes(word) ? 1 : 0);
  }, 0);
}

// GET /api/documents
app.get('/api/documents', (req, res) => {
  const list = documents.map(doc => ({
    id: doc.id,
    name: doc.name,
    preview: doc.content.slice(0, 120) + (doc.content.length > 120 ? '...' : ''),
    chunkCount: doc.chunks.length,
  }));
  res.json(list);
});

// POST /api/documents
app.post('/api/documents', (req, res) => {
  const { name, content } = req.body;
  if (!name || !content) {
    return res.status(400).json({ error: 'name and content are required' });
  }
  const doc = {
    id: nextId++,
    name: name.trim(),
    content: content.trim(),
    chunks: chunkContent(content.trim()),
  };
  documents.push(doc);
  res.status(201).json({ id: doc.id, name: doc.name, chunkCount: doc.chunks.length });
});

// DELETE /api/documents/:id
app.delete('/api/documents/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const idx = documents.findIndex(d => d.id === id);
  if (idx === -1) return res.status(404).json({ error: 'Document not found' });
  documents.splice(idx, 1);
  res.json({ success: true });
});

// POST /api/chat
app.post('/api/chat', async (req, res) => {
  const { question } = req.body;
  if (!question) return res.status(400).json({ error: 'question is required' });

  if (documents.length === 0) {
    return res.status(400).json({ error: 'No documents in the knowledge base. Please add a document first.' });
  }

  if (!DEEPSEEK_API_KEY) {
    return res.status(500).json({ error: 'DEEPSEEK_API_KEY not configured' });
  }

  // RAG: keyword scoring across all chunks
  const queryWords = question.toLowerCase().split(/\W+/).filter(w => w.length > 2);

  const allChunks = [];
  for (const doc of documents) {
    for (const chunk of doc.chunks) {
      allChunks.push({ docId: doc.id, docName: doc.name, chunk });
    }
  }

  const scored = allChunks
    .map(item => ({ ...item, score: scoreChunk(item.chunk, queryWords) }))
    .sort((a, b) => b.score - a.score);

  const top3 = scored.slice(0, 3);
  const sources = [...new Set(top3.map(c => c.docName))];

  const contextText = top3
    .map((item, i) => `[Source: ${item.docName}]\n${item.chunk}`)
    .join('\n---\n');

  const systemPrompt = `You are an enterprise knowledge base assistant. Answer using ONLY the provided context. If the answer is not in the context, say so clearly.

CONTEXT:
${contextText}`;

  try {
    const response = await axios.post(
      `${PS_GATEWAY_URL}/chat/completions`,
      {
        model: 'deepseek-chat',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: question },
        ],
      },
      {
        headers: {
          Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
          'ps-app-id': PS_APP_ID || '',
          'forward-domain': 'api.deepseek.com',
          'Content-Type': 'application/json',
        },
        timeout: 30000,
      }
    );

    const answer = response.data.choices?.[0]?.message?.content || 'No response received.';
    res.json({ answer, sources });
  } catch (err) {
    const status = err.response?.status;
    const detail = err.response?.data || err.message;
    console.error('Gateway error:', status, detail);
    res.status(502).json({
      error: 'Failed to get response from gateway',
      detail: typeof detail === 'object' ? JSON.stringify(detail) : detail,
    });
  }
});

app.listen(PORT, () => {
  console.log(`Knowledge Base server running on http://localhost:${PORT}`);
  console.log(`Gateway URL: ${PS_GATEWAY_URL}`);
  if (!DEEPSEEK_API_KEY) console.warn('WARNING: DEEPSEEK_API_KEY not set');
  if (!PS_APP_ID) console.warn('WARNING: PS_APP_ID not set');
});
