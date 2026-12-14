// The AI panel: the board as a short text, a question, and an answer.
//
// The app starts with a model on this computer, where one is running: Ollama,
// LM Studio, a llama.cpp server or NoGPU. All of them speak the OpenAI API, so
// one call covers them. WebLLM runs a model inside this browser and needs no
// server. Any other OpenAI-compatible address and key also works. A key stays
// in this browser, under one key that starts with syncraft.

const KEY = 'syncraft.ai';

export const AI_PROVIDERS = [
  {
    key: 'ollama',
    name: 'Ollama, on this computer',
    url: 'http://localhost:11434/v1',
    model: 'llama3.2',
    needsKey: false,
    hint: 'Start Ollama, then pull a model: ollama pull llama3.2. It answers on port 11434.',
  },
  {
    key: 'lmstudio',
    name: 'LM Studio, on this computer',
    url: 'http://localhost:1234/v1',
    model: '',
    needsKey: false,
    hint: 'Load a model in LM Studio, open the Local Server tab, then press Start.',
  },
  {
    key: 'llamacpp',
    name: 'llama.cpp server, on this computer',
    url: 'http://localhost:8080/v1',
    model: '',
    needsKey: false,
    hint: 'Run llama-server with your model file. It answers on port 8080.',
  },
  {
    key: 'nogpu',
    name: 'NoGPU, on this computer',
    url: 'http://localhost:8080/v1',
    model: '',
    needsKey: false,
    hint: 'Start NoGPU, then write its address and model here. Any OpenAI-compatible port works.',
  },
  {
    key: 'webllm',
    name: 'WebLLM, inside this browser',
    url: '',
    model: 'Llama-3.2-1B-Instruct-q4f32_1-MLC',
    needsKey: false,
    hint: 'Runs the model in this page. The first use downloads it. Needs a browser with WebGPU, such as Chrome or Edge.',
  },
  {
    key: 'custom',
    name: 'Other, with an address and a key',
    url: '',
    model: '',
    needsKey: true,
    hint: 'Any service that speaks the OpenAI chat API. The app sends the key only to this address.',
  },
];

export function aiProvider(key) {
  return AI_PROVIDERS.find((item) => item.key === key) || AI_PROVIDERS[0];
}

export function aiConfig() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch (e) {
    return { provider: 'ollama', url: AI_PROVIDERS[0].url, model: AI_PROVIDERS[0].model, key: '', about: '' };
  }
  let cfg = {};
  if (raw) {
    try { cfg = JSON.parse(raw) || {}; } catch (e) { cfg = {}; }
  }
  const provider = AI_PROVIDERS.some((item) => item.key === cfg.provider) ? cfg.provider : 'ollama';
  const preset = aiProvider(provider);
  return {
    provider,
    url: String(cfg.url || preset.url),
    model: String(cfg.model || preset.model),
    key: String(cfg.key || ''),
    about: String(cfg.about || ''),
  };
}

export function saveAiConfig(cfg) {
  const provider = AI_PROVIDERS.some((item) => item.key === cfg.provider) ? cfg.provider : 'ollama';
  const out = {
    provider,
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
  if (!cfg) return false;
  if (!cfg.model) return false;
  if (cfg.provider === 'webllm') return true;
  return Boolean(cfg.url);
}

// The part of the board the AI reads, and the question.
function messagesFor(about, board, question) {
  const system = [
    'You read a board of cards and strings from Syncraft, an app for notes and mind maps.',
    'A card is one idea. A string joins two cards. The numbers (1, 1a, 1b) show the tree:',
    '1 is the top card, 1a hangs under it. A number that ends in <> is a two-way pair.',
    about ? 'What the person wants from you: ' + about : '',
    'Answer in short sentences. Name the cards you use. Write no markdown table.',
  ].filter(Boolean).join('\n');
  const user = 'The board:\n' + board + '\n\nMy question: ' + question;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

let engine = null;
let engineId = '';

// WebLLM keeps a model in the page. The first answer downloads it.
async function askWebLLM(model, messages, onNote) {
  if (!('gpu' in navigator)) {
    throw new Error('This browser has no WebGPU. Use Chrome or Edge, or pick a local server such as Ollama.');
  }
  const lib = await import('https://esm.run/@mlc-ai/web-llm');
  if (!engine || engineId !== model) {
    engine = await lib.CreateMLCEngine(model, {
      initProgressCallback: (report) => {
        if (typeof onNote === 'function' && report && report.text) onNote(report.text);
      },
    });
    engineId = model;
  }
  const reply = await engine.chat.completions.create({ messages, temperature: 0.4 });
  const choice = (reply.choices || [])[0] || {};
  const message = choice.message || {};
  return String(message.content || '').trim() || 'The model sent an empty answer.';
}

// One turn: the system text holds the board, the user text holds the question.
export async function askBoard(cfg, about, board, question, onNote) {
  const messages = messagesFor(about, board, question);
  if (cfg.provider === 'webllm') return askWebLLM(cfg.model, messages, onNote);

  const res = await fetch(cfg.url.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    headers: Object.assign(
      { 'Content-Type': 'application/json' },
      cfg.key ? { Authorization: 'Bearer ' + cfg.key } : {},
    ),
    body: JSON.stringify({ model: cfg.model, messages, temperature: 0.4 }),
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
