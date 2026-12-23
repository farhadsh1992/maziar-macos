// OO-shee's answers: Markdown (GitHub flavour), mathematics with KaTeX ($…$, $$…$$, \(…\), \[…\]) and code blocks
// with LaTeX / BibTeX highlighting and buttons to copy the code, insert it at the cursor or replace the selection.
import { memo, useMemo, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import katex from 'katex';
import 'katex/dist/katex.min.css';

const MATH_BLOCK = 'ooshee-math';
const INLINE_MARK = '\u2063m\u2063';

/** Turns maths outside code into code nodes the renderer below draws with KaTeX. */
export function prepareMath(markdown: string) {
  const parts = markdown.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g);
  return parts.map((part, index) => {
    if (index % 2) return part; // code: untouched
    return part
      .replace(/\$\$([\s\S]+?)\$\$/g, (_m, body) => `\n\`\`\`${MATH_BLOCK}\n${body.trim()}\n\`\`\`\n`)
      .replace(/\\\[([\s\S]+?)\\\]/g, (_m, body) => `\n\`\`\`${MATH_BLOCK}\n${body.trim()}\n\`\`\`\n`)
      .replace(/\\\((.+?)\\\)/g, (_m, body) => `\`${INLINE_MARK}${body.replace(/`/g, '')}\``)
      // $…$: not "$5 and $6" (a digit right after the opening $ followed by a space is money, not maths).
      .replace(/(^|[^\\$\w])\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\w)/g, (_m, before, body) => `${before}\`${INLINE_MARK}${body.replace(/`/g, '')}\``);
  }).join('');
}

function renderMath(source: string, display: boolean) {
  try {
    return katex.renderToString(source, { displayMode: display, throwOnError: false, trust: false, strict: 'ignore', maxExpand: 200, maxSize: 20 });
  } catch {
    return '';
  }
}

// ── A small highlighter for LaTeX and BibTeX (and plain text for other languages). ──
type Token = { text: string; kind?: 'cmd' | 'comment' | 'math' | 'brace' | 'key' | 'type' | 'string' };

function highlightLatex(code: string): Token[] {
  const tokens: Token[] = [];
  const re = /(%[^\n]*)|(\\[a-zA-Z@]+\*?|\\.)|(\$\$?[^$]*\$\$?)|([{}[\]])/g;
  let last = 0;
  for (let m = re.exec(code); m; m = re.exec(code)) {
    if (m.index > last) tokens.push({ text: code.slice(last, m.index) });
    tokens.push({ text: m[0], kind: m[1] ? 'comment' : m[2] ? 'cmd' : m[3] ? 'math' : 'brace' });
    last = m.index + m[0].length;
  }
  if (last < code.length) tokens.push({ text: code.slice(last) });
  return tokens;
}

function highlightBibtex(code: string): Token[] {
  const tokens: Token[] = [];
  const re = /(@[a-zA-Z]+)|(^\s*[a-zA-Z_-]+(?=\s*=))|("[^"]*")|([{}])|(%[^\n]*)/gm;
  let last = 0;
  for (let m = re.exec(code); m; m = re.exec(code)) {
    if (m.index > last) tokens.push({ text: code.slice(last, m.index) });
    tokens.push({ text: m[0], kind: m[1] ? 'type' : m[2] ? 'key' : m[3] ? 'string' : m[4] ? 'brace' : 'comment' });
    last = m.index + m[0].length;
  }
  if (last < code.length) tokens.push({ text: code.slice(last) });
  return tokens;
}

function Highlighted({ code, language }: { code: string; language: string }) {
  const tokens = /^(latex|tex|ctx)$/.test(language) ? highlightLatex(code) : /^(bibtex|bib)$/.test(language) ? highlightBibtex(code) : [{ text: code }];
  return <>{tokens.map((token, index) => token.kind ? <span key={index} className={`oo-syn-${token.kind}`}>{token.text}</span> : token.text)}</>;
}

export type CodeActions = {
  onInsert?: (code: string, language: string) => void;
  onReplace?: (code: string, language: string) => void;
  canReplace?: boolean;
};

function CodeBlock({ code, language, actions }: { code: string; language: string; actions?: CodeActions }) {
  const [copied, setCopied] = useState(false);
  const insertable = /^(latex|tex|bibtex|bib|ctx|)$/.test(language);
  return (
    <div className="oo-code">
      <div className="oo-code-bar">
        <span className="oo-code-lang">{language || 'text'}</span>
        <span className="oo-spacer" />
        <button type="button" className="oo-mini" onClick={() => {
          navigator.clipboard?.writeText(code).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1400); }).catch(() => {});
        }}>{copied ? 'Copied' : 'Copy'}</button>
        {actions?.onInsert && insertable && (
          <button type="button" className="oo-mini" title="Insert at the cursor in the open file" onClick={() => actions.onInsert?.(code, language)}>Insert</button>
        )}
        {actions?.onReplace && insertable && (
          <button type="button" className="oo-mini" disabled={!actions.canReplace} title={actions.canReplace ? 'Replace the selected text (or the text the command was about)' : 'Select text in the editor first'}
            onClick={() => actions.onReplace?.(code, language)}>Replace</button>
        )}
      </div>
      <pre><code><Highlighted code={code} language={language} /></code></pre>
    </div>
  );
}

function MarkdownView({ text, actions }: { text: string; actions?: CodeActions }) {
  const prepared = useMemo(() => prepareMath(text || ''), [text]);
  return (
    <div className="oo-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>,
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }) => {
            const raw = String(children ?? '');
            const language = /language-([\w-]+)/.exec(className || '')?.[1] || '';
            if (language === MATH_BLOCK) {
              const html = renderMath(raw.trim(), true);
              return html ? <div className="oo-math-block" dangerouslySetInnerHTML={{ __html: html }} /> : <pre>{raw}</pre>;
            }
            if (raw.startsWith(INLINE_MARK)) {
              const body = raw.slice(INLINE_MARK.length);
              const html = renderMath(body, false);
              return html ? <span className="oo-math" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{body}</code>;
            }
            // A fenced block has a language class or contains a line break; anything else is inline code.
            if (className || raw.includes('\n')) return <CodeBlock code={raw.replace(/\n$/, '')} language={language} actions={actions} />;
            return <code>{children as ReactNode}</code>;
          }
        }}
      >
        {prepared}
      </ReactMarkdown>
    </div>
  );
}

export default memo(MarkdownView);
