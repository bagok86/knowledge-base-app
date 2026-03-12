// ── State ──────────────────────────────────────────────────────────────────
let documents = [];
let isLoading = false;

// ── DOM refs ───────────────────────────────────────────────────────────────
const docList       = document.getElementById('doc-list');
const emptyDocs     = document.getElementById('empty-docs');
const addDocBtn     = document.getElementById('add-doc-btn');
const modalOverlay  = document.getElementById('modal-overlay');
const modalCancel   = document.getElementById('modal-cancel');
const modalSave     = document.getElementById('modal-save');
const modalError    = document.getElementById('modal-error');
const docNameInput  = document.getElementById('doc-name');
const docContent    = document.getElementById('doc-content');
const messagesEl    = document.getElementById('messages');
const welcome       = document.getElementById('welcome');
const chatInput     = document.getElementById('chat-input');
const sendBtn       = document.getElementById('send-btn');

// ── Documents ──────────────────────────────────────────────────────────────
async function loadDocuments() {
  try {
    const res = await fetch('/api/documents');
    documents = await res.json();
    renderDocuments();
  } catch (err) {
    console.error('Failed to load documents', err);
  }
}

function renderDocuments() {
  // Remove existing doc items (keep empty-docs node)
  [...docList.querySelectorAll('.doc-item')].forEach(el => el.remove());

  if (documents.length === 0) {
    emptyDocs.style.display = '';
    return;
  }
  emptyDocs.style.display = 'none';

  documents.forEach(doc => {
    const item = document.createElement('div');
    item.className = 'doc-item';
    item.dataset.id = doc.id;
    item.innerHTML = `
      <div class="doc-item-info">
        <div class="doc-item-name" title="${esc(doc.name)}">${esc(doc.name)}</div>
        <div class="doc-item-preview">${esc(doc.preview)}</div>
        <div class="doc-item-meta">${doc.chunkCount} chunk${doc.chunkCount !== 1 ? 's' : ''}</div>
      </div>
      <button class="doc-delete-btn" title="Remove document" aria-label="Delete ${esc(doc.name)}">✕</button>
    `;
    item.querySelector('.doc-delete-btn').addEventListener('click', () => deleteDocument(doc.id));
    docList.appendChild(item);
  });
}

async function deleteDocument(id) {
  try {
    await fetch(`/api/documents/${id}`, { method: 'DELETE' });
    documents = documents.filter(d => d.id !== id);
    renderDocuments();
  } catch (err) {
    console.error('Delete failed', err);
  }
}

// ── Modal ──────────────────────────────────────────────────────────────────
function openModal() {
  docNameInput.value = '';
  docContent.value = '';
  modalError.style.display = 'none';
  modalOverlay.classList.remove('hidden');
  docNameInput.focus();
}

function closeModal() {
  modalOverlay.classList.add('hidden');
}

async function saveDocument() {
  const name = docNameInput.value.trim();
  const content = docContent.value.trim();

  if (!name) { showModalError('Please enter a document name.'); return; }
  if (!content) { showModalError('Please paste some document content.'); return; }

  modalSave.disabled = true;
  modalError.style.display = 'none';

  try {
    const res = await fetch('/api/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, content }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to save');
    }
    closeModal();
    await loadDocuments();
  } catch (err) {
    showModalError(err.message);
  } finally {
    modalSave.disabled = false;
  }
}

function showModalError(msg) {
  modalError.textContent = msg;
  modalError.style.display = '';
}

addDocBtn.addEventListener('click', openModal);
modalCancel.addEventListener('click', closeModal);
modalSave.addEventListener('click', saveDocument);
modalOverlay.addEventListener('click', e => { if (e.target === modalOverlay) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

// ── Chat ───────────────────────────────────────────────────────────────────
function hideWelcome() {
  if (welcome) welcome.remove();
}

function appendMessage(role, text, sources) {
  hideWelcome();
  const msg = document.createElement('div');
  msg.className = `msg ${role}`;

  const roleLabel = role === 'user' ? 'You' : 'Assistant';
  let html = `
    <div class="msg-role">${roleLabel}</div>
    <div class="msg-bubble">${esc(text)}</div>
  `;

  if (sources && sources.length > 0) {
    const tags = sources.map(s => `<span class="source-tag">${esc(s)}</span>`).join('');
    html += `<div class="msg-sources"><span>Sources:</span>${tags}</div>`;
  }

  msg.innerHTML = html;
  messagesEl.appendChild(msg);
  scrollToBottom();
  return msg;
}

function appendSpinner() {
  hideWelcome();
  const msg = document.createElement('div');
  msg.className = 'msg assistant spinner-msg';
  msg.innerHTML = `
    <div class="msg-role">Assistant</div>
    <div class="msg-bubble"><div class="spinner"></div>Thinking…</div>
  `;
  messagesEl.appendChild(msg);
  scrollToBottom();
  return msg;
}

function appendError(text) {
  const msg = document.createElement('div');
  msg.className = 'msg assistant';
  msg.innerHTML = `
    <div class="msg-role">Error</div>
    <div class="msg-bubble error-msg">${esc(text)}</div>
  `;
  messagesEl.appendChild(msg);
  scrollToBottom();
}

function scrollToBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

async function sendMessage() {
  const question = chatInput.value.trim();
  if (!question || isLoading) return;

  isLoading = true;
  sendBtn.disabled = true;
  chatInput.value = '';
  chatInput.style.height = '';

  appendMessage('user', question);
  const spinner = appendSpinner();

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    });
    const data = await res.json();
    spinner.remove();

    if (!res.ok) {
      appendError(data.error || 'Unknown error');
    } else {
      appendMessage('assistant', data.answer, data.sources);
    }
  } catch (err) {
    spinner.remove();
    appendError('Network error: ' + err.message);
  } finally {
    isLoading = false;
    sendBtn.disabled = false;
    chatInput.focus();
  }
}

sendBtn.addEventListener('click', sendMessage);
chatInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

// Auto-resize textarea
chatInput.addEventListener('input', () => {
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(chatInput.scrollHeight, 140) + 'px';
});

// ── Utils ──────────────────────────────────────────────────────────────────
function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── Init ───────────────────────────────────────────────────────────────────
loadDocuments();
