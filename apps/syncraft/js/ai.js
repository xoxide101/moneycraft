// The AI panel: the board as a short text, a question, and an answer from an
// OpenAI-compatible service. The key stays in this browser, under one key that
// starts with syncraft., and the app sends it only to the address you set.

const KEY = 'syncraft.ai';

export function aiConfig() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch (e) {
    return { url: 'https://api.baseten.co/v1', model: '', key: '', about: '' };
  }
  if (!raw) return { url: 'https://api.baseten.co/v1', model: '', key: '', about: '' };
  try {
    const cfg = JSON.parse(raw) || {};
    return {
      url: String(cfg.url || 'https://api.baseten.co/v1'),
      model: String(cfg.model || ''),
      key: String(cfg.key || ''),
      about: String(cfg.about || ''),
    };
  } catch (e) {
    return { url: 'https://api.baseten.co/v1', model: '', key: '', about: '' };
  }
}

export function saveAiConfig(cfg) {
  const out = {
    url: String(cfg.url || '').replace(/\/+$/, ''),
    model: String(cfg.model || '').trim(),
    key: String(cfg.key || '').trim(),
    about: String(cfg.about || '').slice(0, 1200),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(out));
  } catch (e) { /* a full store keeps the panel working for this visit */ }
  return out;
}

export function aiReady(cfg) {
  return Boolean(cfg && cfg.url && cfg.model && cfg.key);
}

// One turn: the system text holds the board, the user text holds the question.
export async function askBoard(cfg, about, board, question) {
  const system = [
    'You read a board of cards and strings from Syncraft, an app for notes and mind maps.',
    'A card is one idea. A string joins two cards. The numbers (1, 1a, 1b) show the tree:',
    '1 is the top card, 1a hangs under it. A number that ends in <> is a two-way pair.',
    about ? 'What the person wants from you: ' + about : '',
    'Answer in short sentences. Name the cards you use. Write no markdown table.',
  ].filter(Boolean).join('\n');
  const user = 'The board:\n' + board + '\n\nMy question: ' + question;
  const res = await fetch(cfg.url.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + cfg.key,
    },
    body: JSON.stringify({
      model: cfg.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature: 0.4,
    }),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      detail = (body && body.error && (body.error.message || body.error)) || '';
    } catch (e) { detail = ''; }
    const error = new Error('The AI answered ' + res.status + '.' + (detail ? ' ' + String(detail).slice(0, 160) : ''));
    error.status = res.status;
    throw error;
  }
  const data = await res.json();
  const choice = (data.choices || [])[0] || {};
  const message = choice.message || {};
  let text = message.content;
  if (Array.isArray(text)) text = text.map((part) => part.text || '').join('');
  return String(text || '').trim() || 'The AI sent an empty answer.';
}
