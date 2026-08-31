import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { postAIQuery } from '../lib/api';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  citations?: any[];
  confidence?: number;
  duration_ms?: number;
}

function ThinkingIndicator() {
  const [elapsed, setElapsed] = useState(0);
  const start = useRef(Date.now());

  useEffect(() => {
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - start.current) / 1000)), 500);
    return () => clearInterval(t);
  }, []);

  const stages = [
    { at: 0,  label: 'Searching knowledge graph...' },
    { at: 5,  label: 'Retrieving related documents...' },
    { at: 10, label: 'Building context for AI...' },
    { at: 15, label: 'AI model reasoning (may take 30–60s on CPU)...' },
    { at: 40, label: 'Still thinking — almost there...' },
  ];
  const stage = [...stages].reverse().find((s) => elapsed >= s.at) ?? stages[0];

  return (
    <div className="flex justify-start">
      <div className="bg-gray-800 rounded-xl px-4 py-3 text-sm text-gray-300 max-w-md">
        <div className="flex items-center gap-2 mb-1">
          <span className="flex gap-1">
            <span className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-bounce [animation-delay:0ms]" />
            <span className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-bounce [animation-delay:150ms]" />
            <span className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-bounce [animation-delay:300ms]" />
          </span>
          <span className="text-gray-400 text-xs">{elapsed}s</span>
        </div>
        <p className="text-gray-400 text-xs">{stage.label}</p>
      </div>
    </div>
  );
}

// Renders AI response text with basic markdown-like formatting
function FormattedResponse({ text }: Readonly<{ text: string }>) {
  const lines = text.split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  function renderInline(raw: string): React.ReactNode {
    const parts = raw.split(/(\*\*[^*]+\*\*|__[^_]+__)/g);
    return parts.map((part, idx) => {
      if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__'))) {
        return <strong key={`bold-${idx}`} className="font-semibold text-white">{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        return <code key={`code-${idx}`} className="bg-gray-700 text-blue-300 px-1 py-0.5 rounded text-xs font-mono">{part.slice(1, -1)}</code>;
      }
      return part;
    });
  }

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') {
      i++;
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      let cls = 'text-sm font-semibold text-gray-200 mt-2 mb-0.5';
      if (level === 1) {
        cls = 'text-base font-bold text-white mt-3 mb-1';
      } else if (level === 2) {
        cls = 'text-sm font-bold text-gray-100 mt-2 mb-1';
      }
      elements.push(<p key={`heading-${i}`} className={cls}>{renderInline(headingMatch[2])}</p>);
      i++;
      continue;
    }

    // Bullet list: lines starting with - or * or •
    if (/^[-*•]\s/.test(trimmed)) {
      const items: React.ReactNode[] = [];
      while (i < lines.length && /^[-*•]\s/.test(lines[i].trim())) {
        items.push(
          <li key={i} className="flex gap-2 leading-relaxed">
            <span className="text-blue-400 mt-1 shrink-0">•</span>
            <span>{renderInline(lines[i].trim().replace(/^[-*•]\s/, ''))}</span>
          </li>
        );
        i++;
      }
      elements.push(<ul key={`ul-${i}`} className="space-y-1 my-2">{items}</ul>);
      continue;
    }

    // Numbered list: lines starting with 1. 2. etc.
    if (/^\d+\.\s/.test(trimmed)) {
      const items: React.ReactNode[] = [];
      let num = 1;
      while (i < lines.length && /^\d+\.\s/.test(lines[i].trim())) {
        items.push(
          <li key={i} className="flex gap-2 leading-relaxed">
            <span className="text-blue-400 font-mono text-xs mt-1 w-4 shrink-0">{num}.</span>
            <span>{renderInline(lines[i].trim().replace(/^\d+\.\s/, ''))}</span>
          </li>
        );
        i++;
        num++;
      }
      elements.push(<ol key={`ol-${i}`} className="space-y-1 my-2">{items}</ol>);
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(trimmed)) {
      elements.push(<hr key={i} className="border-gray-700 my-2" />);
      i++;
      continue;
    }

    // Regular paragraph
    elements.push(
      <p key={i} className="leading-relaxed text-gray-100">
        {renderInline(trimmed)}
      </p>
    );
    i++;
  }

  return <div className="space-y-1.5 text-sm">{elements}</div>;
}

const SAMPLE_QUESTIONS = [
  'Who owns Payment Service?',
  'What breaks if User Auth API changes?',
  'Which services have no owner?',
  'Show me the health score for API Gateway.',
  'What services have a bus factor of 1?',
];

const STORAGE_KEY = 'graphforge-ai-chat-history';

export default function AIAssistant() {
  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      return saved ? (JSON.parse(saved) as Message[]) : [];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // sessionStorage quota exceeded — ignore
    }
  }, [messages]);

  // Auto-submit prefilled query from Architecture "Ask AI" buttons
  useEffect(() => {
    const prefill = sessionStorage.getItem('graphforge-ai-prefill');
    if (prefill) {
      sessionStorage.removeItem('graphforge-ai-prefill');
      sendQuery(prefill);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function sendQuery(query: string) {
    if (!query.trim() || loading) return;
    setMessages((prev) => [...prev, { role: 'user', content: query }]);
    setInput('');
    setLoading(true);
    try {
      const response = await postAIQuery(query);
      const answer = response?.answer ?? response?.result ?? String(response ?? '');
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: answer || 'No answer returned.',
          citations: response?.citations,
          confidence: response?.confidence,
          duration_ms: response?.duration_ms,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: 'Error reaching the AI assistant. Please try again.' },
      ]);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await sendQuery(input);
  }

  async function ask(q: string) {
    await sendQuery(q);
  }

  function clearHistory() {
    setMessages([]);
    sessionStorage.removeItem(STORAGE_KEY);
  }

  return (
    <div className="flex flex-col h-full p-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-2xl font-semibold">AI Engineering Assistant</h2>
          <p className="text-gray-500 text-xs mt-0.5">Ask anything about your engineering estate — powered by GraphForge AI</p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={clearHistory}
            className="text-xs text-gray-500 hover:text-gray-300 transition-colors px-2 py-1 rounded hover:bg-gray-800"
          >
            Clear history
          </button>
        )}
      </div>

      <div className="flex-1 overflow-auto space-y-5 mb-4 bg-gray-950 rounded-xl border border-gray-800 p-4">
        {messages.length === 0 && (
          <div className="space-y-4 mt-2">
            <div className="flex items-center gap-3">
              <svg width="36" height="36" viewBox="0 0 32 32" fill="none">
                <circle cx="8"  cy="16" r="3" fill="#3B82F6" fillOpacity="0.8"/>
                <circle cx="24" cy="9"  r="3" fill="#3B82F6" fillOpacity="0.8"/>
                <circle cx="24" cy="23" r="3" fill="#3B82F6" fillOpacity="0.8"/>
                <line x1="11" y1="14.8" x2="21" y2="10.4" stroke="#3B82F6" strokeWidth="1.5" strokeLinecap="round"/>
                <line x1="11" y1="17.2" x2="21" y2="21.6" stroke="#3B82F6" strokeWidth="1.5" strokeLinecap="round"/>
              </svg>
              <div>
                <p className="text-gray-300 text-sm font-medium">Ask me anything about your engineering estate</p>
                <p className="text-gray-600 text-xs mt-0.5">Ownership · Health Scores · Dependencies · Impact Analysis</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {SAMPLE_QUESTIONS.map((q) => (
                <button
                  type="button"
                  key={q}
                  onClick={() => ask(q)}
                  className="text-xs px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white rounded-full border border-gray-700 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
            <p className="text-gray-700 text-xs">Note: First response may take 30–60 seconds (local AI on CPU). Subsequent questions with cached results are faster.</p>
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={`${msg.role}-${msg.content.slice(0, 24)}-${i}`} className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            {msg.role === 'assistant' && (
              <div className="w-7 h-7 rounded-full bg-blue-600/20 border border-blue-600/40 flex items-center justify-center shrink-0 mt-0.5">
                <svg width="14" height="14" viewBox="0 0 32 32" fill="none">
                  <circle cx="8"  cy="16" r="3" fill="#3B82F6"/>
                  <circle cx="24" cy="9"  r="3" fill="#3B82F6"/>
                  <circle cx="24" cy="23" r="3" fill="#3B82F6"/>
                  <line x1="11" y1="14.8" x2="21" y2="10.4" stroke="#3B82F6" strokeWidth="2" strokeLinecap="round"/>
                  <line x1="11" y1="17.2" x2="21" y2="21.6" stroke="#3B82F6" strokeWidth="2" strokeLinecap="round"/>
                </svg>
              </div>
            )}
            <div
              className={`rounded-xl px-4 py-3 text-sm ${
                msg.role === 'user'
                  ? 'bg-blue-600 text-white max-w-xl'
                  : 'bg-gray-800 border border-gray-700 text-gray-100 max-w-2xl flex-1'
              }`}
            >
              {msg.role === 'user' ? (
                <p className="leading-relaxed">{msg.content}</p>
              ) : (
                <FormattedResponse text={msg.content} />
              )}

              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-3 pt-3 border-t border-gray-700">
                  <p className="text-xs text-gray-500 mb-1.5 font-medium uppercase tracking-wide">Sources</p>
                  <div className="flex flex-wrap gap-1.5">
                    {msg.citations.map((c: any, ci: number) => {
                      const href = c.type === 'Service'
                        ? `/services/${encodeURIComponent(c.id ?? c.label)}`
                        : null;
                      const citationKey = `${c.label ?? 'citation'}-${ci}`;
                      return href ? (
                        <CitationLink key={citationKey} href={href} label={c.label} />
                      ) : (
                        <span key={citationKey} className="inline-flex items-center text-xs bg-gray-700 px-2.5 py-1 rounded-full text-gray-300">
                          {c.label}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {msg.role === 'assistant' && msg.confidence !== undefined && (
                <div className="flex items-center gap-3 mt-2.5 pt-2 border-t border-gray-700/50">
                  <ConfidenceBadge confidence={msg.confidence} />
                  {msg.duration_ms && (
                    <span className="text-xs text-gray-600">{(msg.duration_ms / 1000).toFixed(1)}s</span>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}

        {loading && <ThinkingIndicator />}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={handleSubmit} className="flex gap-3">
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a question about your engineering estate..."
          disabled={loading}
          className="flex-1 bg-gray-900 border border-gray-700 rounded-xl px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-xl text-sm font-medium transition-colors"
        >
          {loading ? 'Thinking...' : 'Ask'}
        </button>
      </form>
    </div>
  );
}

function CitationLink({ href, label }: Readonly<{ href: string; label: string }>) {
  return (
    <Link
      to={href}
      className="inline-flex items-center gap-1 text-xs bg-blue-900/40 hover:bg-blue-900/60 border border-blue-700/40 px-2.5 py-1 rounded-full text-blue-300 hover:text-blue-200 transition-colors"
    >
      <span className="text-blue-500">↗</span> {label}
    </Link>
  );
}

function ConfidenceBadge({ confidence }: Readonly<{ confidence: number }>) {
  const pct = Math.round(confidence * 100);
  let color = 'text-red-400';
  let bg = 'bg-red-900/30';
  let label = 'Low confidence';

  if (pct >= 70) {
    color = 'text-green-400';
    bg = 'bg-green-900/30';
    label = 'High confidence';
  } else if (pct >= 40) {
    color = 'text-yellow-400';
    bg = 'bg-yellow-900/30';
    label = 'Partial context';
  }

  return (
    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${color} ${bg}`}>
      {label} · {pct}%
    </span>
  );
}
