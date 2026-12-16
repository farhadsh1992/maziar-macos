import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { askHelp, helpArticles, searchHelp, type AIStatus, type HelpArticle, type HelpMatch, type HelpSource } from '../api/client';
import { TaskModelPicker } from './AIModels';

// Settings → Help (Projects page and editor). The pages come from docs/help/*.md, the README feature list and the
// MAX Agentic guides; the server keeps them in a SQLite index (services/help/) that rebuilds itself when they change.
// "Ask about Numenor": hybrid search (BM25 + vectors) picks the best sections and the "Help questions" model answers
// from them, citing [1], [2] … — clicking a citation opens that section.

type Turn = { question: string; answer?: string; sources?: HelpSource[]; matches?: HelpMatch[]; error?: string };

/** Same as the server's slug(): lowercase ASCII words joined with "-". */
function slug(text: string) {
  return (text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/[a-z0-9]+/g) ?? []).join('-').slice(0, 80) || 'section';
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && 'props' in node) return textOf((node as { props: { children?: ReactNode } }).props.children);
  return '';
}

function errorOf(error: unknown): { error: string; matches?: HelpMatch[] } {
  const message = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(message) as { error?: string; matches?: HelpMatch[] };
    return { error: parsed.error ?? message, matches: parsed.matches };
  } catch {
    return { error: message };
  }
}

export default function HelpCenter({ canAsk, aiStatus, onAIStatus }: {
  /** Asking uses the owner's AI: false for invited people. */
  canAsk: boolean;
  aiStatus?: AIStatus;
  onAIStatus?: (status: AIStatus) => void;
}) {
  const { t } = useTranslation();
  const [articles, setArticles] = useState<HelpArticle[]>([]);
  const [loadError, setLoadError] = useState('');
  const [current, setCurrent] = useState<{ id: string; anchor?: string; tick: number }>({ id: '', tick: 0 });
  const [filter, setFilter] = useState('');
  const [results, setResults] = useState<HelpMatch[] | null>(null);
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const askController = useRef<AbortController | null>(null);
  const articleRef = useRef<HTMLDivElement>(null);
  const answersRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    helpArticles()
      .then((data) => { setArticles(data.articles); setCurrent((previous) => previous.id ? previous : { id: data.articles[0]?.id ?? '', tick: 0 }); })
      .catch((error) => setLoadError(errorOf(error).error));
    return () => askController.current?.abort();
  }, []);

  // Search the pages as you type (no AI needed).
  useEffect(() => {
    const query = filter.trim();
    if (!query) { setResults(null); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchHelp(query, controller.signal).then((data) => setResults(data.matches)).catch(() => {});
    }, 220);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [filter]);

  const article = useMemo(() => articles.find((item) => item.id === current.id), [articles, current.id]);

  // Open at a section: the heading (or, in the feature list, the bold feature name) whose slug matches.
  useEffect(() => {
    const host = articleRef.current;
    if (!host) return;
    if (!current.anchor) { host.scrollTop = 0; return; }
    const target = Array.from(host.querySelectorAll<HTMLElement>('h1, h2, h3, h4, strong'))
      .find((element) => slug(element.textContent ?? '') === current.anchor);
    if (!target) { host.scrollTop = 0; return; }
    host.scrollTop = target.getBoundingClientRect().top - host.getBoundingClientRect().top + host.scrollTop - 8;
    target.classList.remove('nm-help-flash');
    void target.offsetWidth;
    target.classList.add('nm-help-flash');
  }, [current, article]);

  useEffect(() => {
    answersRef.current?.scrollTo({ top: answersRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns]);

  const open = (id: string, anchor?: string) => setCurrent((previous) => ({ id, anchor, tick: previous.tick + 1 }));

  const ask = async () => {
    const text = question.trim();
    if (!text || busy) return;
    const controller = new AbortController();
    askController.current = controller;
    const history = turns.flatMap((turn) => turn.answer ? [{ role: 'user' as const, content: turn.question }, { role: 'assistant' as const, content: turn.answer }] : []);
    setTurns((previous) => [...previous, { question: text }]);
    setQuestion('');
    setBusy(true);
    try {
      const reply = await askHelp(text, history, controller.signal);
      setTurns((previous) => previous.map((turn, index) => index === previous.length - 1 ? { ...turn, ...reply } : turn));
      const first = reply.sources[0];
      if (first) open(first.article, first.anchor);
    } catch (error) {
      if (controller.signal.aborted) {
        setTurns((previous) => previous.map((turn, index) => index === previous.length - 1 ? { ...turn, error: t('Stopped.') } : turn));
      } else {
        const problem = errorOf(error);
        setTurns((previous) => previous.map((turn, index) => index === previous.length - 1 ? { ...turn, ...problem } : turn));
      }
    } finally {
      if (askController.current === controller) askController.current = null;
      setBusy(false);
    }
  };

  /** [1] → a link that opens source 1. */
  const withCitations = (answer: string) => answer.replace(/\[(\d{1,2})\](?!\()/g, '[[$1]](#help-source-$1)');

  const matchList = (matches: HelpMatch[]) => (
    <ul className="nm-help-results">
      {matches.map((match, index) => (
        <li key={`${match.article}-${match.section}-${index}`}>
          <button type="button" onClick={() => open(match.article, match.anchor)}>
            <strong>{match.section}</strong>
            <span className="muted">{match.page}</span>
            {match.snippet && <span className="nm-help-snippet">{match.snippet.replace(/[#*`>|]/g, '').slice(0, 160)}…</span>}
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="nm-help">
      {canAsk && (
        <section className="nm-help-ask" aria-label={t('Ask about Numenor')}>
          {turns.length > 0 && (
            <div className="nm-help-answers" ref={answersRef} aria-live="polite">
              {turns.map((turn, index) => (
                <div key={index} className="nm-help-turn">
                  <div className="nm-help-question">{turn.question}</div>
                  {turn.answer ? (
                    <div className="nm-help-answer">
                      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
                        a: ({ href, children }) => {
                          const number = href?.match(/^#help-source-(\d+)$/)?.[1];
                          const source = number ? turn.sources?.find((item) => item.n === Number(number)) : undefined;
                          if (number) {
                            return <button type="button" className="nm-help-cite" title={source ? `${source.page} › ${source.section}` : ''}
                              disabled={!source} onClick={() => source && open(source.article, source.anchor)}>{children}</button>;
                          }
                          return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
                        }
                      }}>{withCitations(turn.answer)}</ReactMarkdown>
                      {turn.sources && turn.sources.length > 0 && (
                        <div className="nm-help-sources">
                          {turn.sources.map((source) => (
                            <button key={source.n} type="button" onClick={() => open(source.article, source.anchor)}>
                              [{source.n}] {source.section}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : turn.error ? (
                    <div className="nm-help-answer">
                      <p role="alert">{turn.error}</p>
                      {turn.matches && turn.matches.length > 0 && <>
                        <p className="muted">{t('These help sections match your question:')}</p>
                        {matchList(turn.matches)}
                      </>}
                    </div>
                  ) : (
                    <div className="nm-help-answer nm-help-thinking" role="status">{t('Looking through Help…')}</div>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="nm-help-ask-row">
            <span className="nm-help-ask-star" aria-hidden="true">✦</span>
            <input className="input" value={question} placeholder={t('Ask about Numenor — e.g. “How do I share a project?”')}
              aria-label={t('Ask about Numenor')}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void ask(); } }} />
            {busy
              ? <button type="button" className="btn ghost" onClick={() => askController.current?.abort()}>{t('Stop')}</button>
              : <button type="button" className="btn" disabled={!question.trim()} onClick={() => void ask()}>{t('Ask')}</button>}
            {turns.length > 0 && !busy && <button type="button" className="btn ghost" onClick={() => setTurns([])}>{t('Clear')}</button>}
          </div>
          {aiStatus && onAIStatus && (
            <div className="nm-help-model">
              <span>{t('Model')}</span>
              <TaskModelPicker task="help" status={aiStatus} onUpdate={onAIStatus} label={t('Model for Help questions')} />
            </div>
          )}
        </section>
      )}
      <div className="nm-help-body">
        <nav className="nm-help-nav" aria-label={t('Help pages')}>
          <input className="input" type="search" value={filter} placeholder={t('Search help')} aria-label={t('Search help')}
            onChange={(event) => setFilter(event.target.value)} />
          {results ? (results.length ? matchList(results) : <p className="muted">{t('Nothing found.')}</p>) : (
            <ul className="nm-help-pages">
              {articles.map((item) => (
                <li key={item.id}>
                  <button type="button" className={item.id === current.id ? 'active' : ''} onClick={() => open(item.id)}>{item.title}</button>
                </li>
              ))}
            </ul>
          )}
        </nav>
        <div className="nm-help-article" ref={articleRef}>
          {loadError ? <p role="alert">{loadError}</p> : article ? (
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
              a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
              h1: ({ children }) => <h1>{children}</h1>,
              h2: ({ children }) => <h2 data-anchor={slug(textOf(children))}>{children}</h2>,
              img: () => null
            }}>{article.markdown}</ReactMarkdown>
          ) : <p className="muted">{t('Loading…')}</p>}
        </div>
      </div>
    </div>
  );
}
