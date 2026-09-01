import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import {
  Bot, Box, Brain, Check, Circle, ExternalLink, FileSearch, Lightbulb,
  Network, Send, Server, Sparkles, Trash2, User,
} from 'lucide-react';
import { postAIQuery } from '../lib/api';
import { Badge, Panel, SectionLabel } from '../components/ui';

interface Citation {
  id?: string;
  label: string;
  type?: string;
}

interface Message {
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  confidence?: number;
  duration_ms?: number;
}

const THINKING_STAGES = [
  { at: 0,  label: 'Searching knowledge graph', icon: Network },
  { at: 5,  label: 'Retrieving related documents', icon: FileSearch },
  { at: 10, label: 'Building context for AI', icon: Box },
  { at: 15, label: 'AI model reasoning', icon: Brain },
] as const;

const ENGAGEMENT_TIPS = [
  'GraphForge scores engineering health across 5 dimensions: ownership, docs, dependency risk, bus factor, and test coverage.',
  'Ownership confidence blends CODEOWNERS files, commit history, PR reviews, and org-chart metadata.',
  'Ask "What breaks if X changes?" to trace blast radius across services and teams before you ship.',
  'A bus factor of 1 means only one person can maintain a service — a strong candidate to document next.',
  'Every answer here is grounded in your live knowledge graph, with citations — not general LLM knowledge.',
  'First response can take 30–60s on local CPU inference. Repeat questions are served from cache almost instantly.',
];

function ThinkingIndicator() {
  const [elapsed, setElapsed] = useState(0);
  const [tipIndex, setTipIndex] = useState(0);
  const start = useRef(Date.now());

  useEffect(() => {
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - start.current) / 1000)), 500);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setTipIndex((i) => (i + 1) % ENGAGEMENT_TIPS.length), 4500);
    return () => clearInterval(t);
  }, []);

  const currentIndex = [...THINKING_STAGES].reverse().findIndex((s) => elapsed >= s.at);
  const activeIndex = THINKING_STAGES.length - 1 - currentIndex;
  const progressPct = Math.min(92, ((activeIndex + 1) / THINKING_STAGES.length) * 100);

  return (
    <div className="flex justify-start gap-3">
      <Avatar role="assistant" />
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-slate-900/70 px-4 py-3.5">
        <div className="mb-3 h-1 w-full overflow-hidden rounded-full bg-white/5">
          <div
            className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-700 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="space-y-1.5">
          {THINKING_STAGES.map((stage, i) => {
            const Icon = stage.icon;
            const done = i < activeIndex;
            const active = i === activeIndex;
            return (
              <div
                key={stage.label}
                className={`flex items-center gap-2 text-xs transition-colors duration-300 ${
                  done ? 'text-emerald-400' : active ? 'text-blue-300' : 'text-slate-600'
                }`}
              >
                {done ? (
                  <Check size={13} className="shrink-0" />
                ) : active ? (
                  <Icon size={13} className="shrink-0 animate-pulse" />
                ) : (
                  <Circle size={13} className="shrink-0" />
                )}
                <span className={active ? 'font-medium' : ''}>
                  {stage.label}
                  {active ? '…' : ''}
                </span>
              </div>
            );
          })}
        </div>

        <div className="my-3 h-px bg-white/10" />

        <p key={tipIndex} className="tip-fade-in flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500">
          <Lightbulb size={12} className="mt-0.5 shrink-0 text-amber-400/70" />
          <span>{ENGAGEMENT_TIPS[tipIndex]}</span>
        </p>

        <div className="mt-2.5 flex items-center justify-between text-[10px] text-slate-600">
          <span>{elapsed}s elapsed</span>
          <span>Local AI · first response may take 30–60s</span>
        </div>
      </div>
    </div>
  );
}

function Avatar({ role }: Readonly<{ role: 'user' | 'assistant' }>) {
  if (role === 'user') {
    return (
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-slate-300 ring-1 ring-white/10">
        <User size={14} />
      </div>
    );
  }
  return (
    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-500/15 text-blue-300 ring-1 ring-blue-500/30">
      <Bot size={14} />
    </div>
  );
}

function AssistantMarkdown({ text }: Readonly<{ text: string }>) {
  return (
    <div className="prose-invert max-w-none space-y-2 text-sm leading-relaxed text-slate-100">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          h1: (props) => <p className="mb-1 mt-3 text-base font-bold text-white first:mt-0" {...props} />,
          h2: (props) => <p className="mb-1 mt-3 text-sm font-bold text-slate-100 first:mt-0" {...props} />,
          h3: ({ children, ...props }) => (
            <h3
              className="mb-2 mt-4 flex items-center gap-2 border-b border-white/10 pb-1.5 text-[15px] font-semibold text-white first:mt-0"
              {...props}
            >
              <Server size={14} className="shrink-0 text-blue-400" />
              {children}
            </h3>
          ),
          p: (props) => <p className="leading-relaxed text-slate-100" {...props} />,
          strong: (props) => <strong className="font-semibold text-blue-200" {...props} />,
          a: (props) => <a className="text-blue-400 underline decoration-blue-700 hover:text-blue-300" target="_blank" rel="noreferrer" {...props} />,
          ul: (props) => <ul className="my-1.5 list-disc space-y-1 pl-5 marker:text-blue-400" {...props} />,
          ol: (props) => <ol className="my-1.5 list-decimal space-y-1 pl-5 marker:text-blue-400" {...props} />,
          li: (props) => <li className="leading-relaxed" {...props} />,
          hr: () => <hr className="my-2 border-white/10" />,
          code: ({ className, children, ...rest }) => {
            const isBlock = /language-/.test(className ?? '');
            if (isBlock) {
              return (
                <pre className="my-2 overflow-x-auto rounded-lg border border-white/10 bg-slate-950/80 p-3 text-xs">
                  <code className="font-mono text-blue-200">{children}</code>
                </pre>
              );
            }
            return (
              <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-xs text-blue-300" {...rest}>
                {children}
              </code>
            );
          },
          table: (props) => (
            <div className="my-2 overflow-x-auto rounded-lg border border-white/10">
              <table className="w-full text-left text-xs" {...props} />
            </div>
          ),
          thead: (props) => <thead className="bg-white/5 text-slate-300" {...props} />,
          th: (props) => <th className="px-2.5 py-1.5 font-semibold" {...props} />,
          td: (props) => <td className="border-t border-white/5 px-2.5 py-1.5 text-slate-200" {...props} />,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

interface ServiceCardData {
  name: string;
  fields: { label: string; value: string }[];
}

// Splits a "### Service\n**Label:** value" answer into per-service card data, so multi-service
// answers render as a card grid instead of one long scroll of headings and bold lines.
function parseServiceCards(text: string): { intro: string; cards: ServiceCardData[]; outro: string } {
  const headingRe = /^###\s+(.+)$/gm;
  const matches = [...text.matchAll(headingRe)];
  if (matches.length === 0) return { intro: text, cards: [], outro: '' };

  const intro = text.slice(0, matches[0].index).trim();
  const cards: ServiceCardData[] = [];
  const outroParts: string[] = [];

  matches.forEach((match, i) => {
    const blockStart = (match.index ?? 0) + match[0].length;
    const blockEnd = i + 1 < matches.length ? matches[i + 1].index! : text.length;
    const block = text.slice(blockStart, blockEnd);
    const name = match[1].trim();

    const fieldRe = /\*\*([^*]+):\*\*\s*([^\n]*)/g;
    const fields: { label: string; value: string }[] = [];
    let fieldMatch: RegExpExecArray | null;
    while ((fieldMatch = fieldRe.exec(block)) !== null) {
      const label = fieldMatch[1].trim();
      const value = fieldMatch[2].trim();
      if (!value) continue;
      if (/related files/i.test(label)) {
        outroParts.push(`**${label}:** ${value}`);
      } else {
        fields.push({ label, value });
      }
    }
    if (fields.length > 0) cards.push({ name, fields });
  });

  return { intro, cards, outro: outroParts.join('\n') };
}

function ServiceInfoCard({ name, fields }: Readonly<ServiceCardData>) {
  return (
    <div className="hover-card group h-full rounded-xl border border-white/10 bg-slate-900/70 p-3.5">
      <div className="mb-2 flex items-center gap-2 border-b border-white/10 pb-2">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 text-blue-300 ring-1 ring-blue-500/30 transition-transform duration-200 group-hover:scale-110">
          <Server size={13} />
        </div>
        <h4 className="text-sm font-semibold text-white transition-all duration-200 group-hover:text-[15px] group-hover:text-blue-200">
          {name}
        </h4>
      </div>
      <dl className="space-y-1.5 text-xs">
        {fields.map((f) => (
          <div key={f.label} className="flex flex-wrap gap-x-1.5">
            <dt className="shrink-0 font-semibold text-blue-300">{f.label}:</dt>
            <dd className="text-slate-300">{f.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function AssistantContent({ text }: Readonly<{ text: string }>) {
  const normalized = normalizeAssistantText(text);
  const { intro, cards, outro } = parseServiceCards(normalized);

  if (cards.length === 0) {
    return <AssistantMarkdown text={normalized} />;
  }

  return (
    <div className="space-y-3">
      {intro && <AssistantMarkdown text={intro} />}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {cards.map((card, i) => (
          <ServiceInfoCard key={`${card.name}-${i}`} name={card.name} fields={card.fields} />
        ))}
      </div>
      {outro && <AssistantMarkdown text={outro} />}
    </div>
  );
}

// Safety net for answers that arrive as plain prose (e.g. a provider/model that ignores the
// formatting instructions) — promotes recognizable "Label: value" facts onto their own bold
// line so they still read consistently even when the backend's Markdown draft wasn't preserved.
const KNOWN_FIELD_LABELS = [
  'Health', 'Owned by', 'Owner', 'Ownership', 'Primary owner', 'Confidence', 'Evidence',
  'Depends on', 'Used by', 'Dependencies', 'Domain', 'Bus Factor', 'Test Coverage',
  'Documentation', 'Dependency Risk', 'Overall risk', 'Affected services', 'Teams to notify',
];

function normalizeAssistantText(text: string): string {
  if (/^###\s+\S/m.test(text)) return text; // already well-formatted — leave it alone
  const labelAlternation = KNOWN_FIELD_LABELS
    .map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  const fieldLinePattern = new RegExp(`(^|[.\\n]\\s*)(${labelAlternation})\\s*:\\s*`, 'gi');
  return text
    .replace(fieldLinePattern, (_match, lineStart: string, label: string) => `${lineStart === '' ? '' : '\n'}**${label}:** `)
    .trim();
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
    <div className="flex h-full flex-col gap-4" style={{ height: 'calc(100vh - 7rem)' }}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300 ring-1 ring-blue-500/30">
            <Sparkles size={18} />
          </div>
          <div>
            <SectionLabel>AI copilot</SectionLabel>
            <h2 className="text-2xl font-semibold text-white">AI Engineering Assistant</h2>
          </div>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={clearHistory}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
          >
            <Trash2 size={13} /> Clear history
          </button>
        )}
      </div>

      <Panel className="flex-1 min-h-0 overflow-auto p-4">
        <div className="space-y-5">
          {messages.length === 0 && (
            <div className="mt-2 space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/15 text-blue-300 ring-1 ring-blue-500/30">
                  <Bot size={18} />
                </div>
                <div>
                  <p className="text-sm font-medium text-slate-200">Ask me anything about your engineering estate</p>
                  <p className="mt-0.5 text-xs text-slate-500">Ownership · Health Scores · Dependencies · Impact Analysis</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {SAMPLE_QUESTIONS.map((q) => (
                  <button
                    type="button"
                    key={q}
                    onClick={() => ask(q)}
                    className="ai-prompt-chip rounded-full px-3 py-1.5 text-xs transition-transform active:scale-95"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-600">Note: First response may take 30–60 seconds (local AI on CPU). Subsequent questions with cached results are faster.</p>
            </div>
          )}

          {messages.map((msg, i) => (
            <div key={`${msg.role}-${msg.content.slice(0, 24)}-${i}`} className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {msg.role === 'assistant' && <Avatar role="assistant" />}
              <div
                className={`rounded-2xl px-4 py-3 text-sm ${
                  msg.role === 'user'
                    ? 'max-w-xl bg-blue-600 text-white'
                    : 'max-w-2xl flex-1 border border-white/10 bg-slate-900/70 text-slate-100'
                }`}
              >
                {msg.role === 'user' ? (
                  <p className="leading-relaxed">{msg.content}</p>
                ) : (
                  <AssistantContent text={msg.content} />
                )}

                {msg.citations && msg.citations.length > 0 && (
                  <div className="mt-3 border-t border-white/10 pt-3">
                    <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">Sources</p>
                    <div className="flex flex-wrap gap-1.5">
                      {msg.citations.map((c, ci: number) => {
                        const href = c.type === 'Service'
                          ? `/services/${encodeURIComponent(c.id ?? c.label)}`
                          : null;
                        const citationKey = `${c.label ?? 'citation'}-${ci}`;
                        return href ? (
                          <CitationLink key={citationKey} href={href} label={c.label} />
                        ) : (
                          <Badge key={citationKey} tone="slate">{c.label}</Badge>
                        );
                      })}
                    </div>
                  </div>
                )}

                {msg.role === 'assistant' && msg.confidence !== undefined && (
                  <div className="mt-2.5 flex items-center gap-3 border-t border-white/10 pt-2">
                    <ConfidenceBadge confidence={msg.confidence} />
                    {msg.duration_ms && (
                      <span className="text-xs text-slate-500">{(msg.duration_ms / 1000).toFixed(1)}s</span>
                    )}
                  </div>
                )}
              </div>
              {msg.role === 'user' && <Avatar role="user" />}
            </div>
          ))}

          {loading && <ThinkingIndicator />}
          <div ref={bottomRef} />
        </div>
      </Panel>

      <form onSubmit={handleSubmit} className="flex gap-3">
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a question about your engineering estate..."
          disabled={loading}
          className="flex-1 rounded-xl border border-white/10 bg-slate-950/60 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-blue-500/60 focus:outline-none disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition-all hover:bg-blue-500 active:scale-95 disabled:opacity-50 disabled:active:scale-100"
        >
          <Send size={14} /> {loading ? 'Thinking...' : 'Ask'}
        </button>
      </form>
    </div>
  );
}

function CitationLink({ href, label }: Readonly<{ href: string; label: string }>) {
  return (
    <Link
      to={href}
      className="inline-flex items-center gap-1 rounded-full border border-blue-700/40 bg-blue-900/40 px-2.5 py-1 text-xs text-blue-300 transition-colors hover:bg-blue-900/60 hover:text-blue-200"
    >
      <ExternalLink size={11} /> {label}
    </Link>
  );
}

function ConfidenceBadge({ confidence }: Readonly<{ confidence: number }>) {
  const pct = Math.round(confidence * 100);
  let tone: 'green' | 'amber' | 'red' = 'red';
  let label = 'Low confidence';

  if (pct >= 70) {
    tone = 'green';
    label = 'High confidence';
  } else if (pct >= 40) {
    tone = 'amber';
    label = 'Partial context';
  }

  return <Badge tone={tone}>{label} · {pct}%</Badge>;
}
