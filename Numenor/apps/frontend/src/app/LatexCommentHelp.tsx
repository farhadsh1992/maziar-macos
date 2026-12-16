import { useTranslation } from 'react-i18next';
import { answerMarker, chatPrefixes } from '../latex/chatPrefixes';

// Maziar: Settings → Comments: a reminder of the % comment rules and of the editor's suggestions.
const colors: [string, string][] = [['g', 'green'], ['r', 'red'], ['b', 'blue'], ['p', 'purple'], ['o', 'orange']];

export function LatexCommentHelp({ open = false }: { open?: boolean }) {
  const { t } = useTranslation();
  const p = chatPrefixes();
  const prefixList = `${p.chat}, ${p.ai}, ${p.chatgpt}`;
  return (
    <details className="nm-comment-help" open={open}>
      <summary>{t('Comment rules (%) and suggestions')}</summary>
      <p className="muted">{t('Comments are never printed in the PDF.')}</p>
      <table>
        <tbody>
          <tr>
            <td><code>% text</code></td>
            <td>{t('Normal comment. Cmd/Ctrl + / comments or uncomments the selected lines. Write \\% for a real percent sign.')}</td>
          </tr>
          <tr>
            <td><code className="nm-ch-note">%%% text</code></td>
            <td>{t('Note: from %%% to the end of the line is shown in bold green. Can go anywhere on a line.')}</td>
          </tr>
          <tr>
            <td><code>{p.chat} …</code><br /><code>{p.ai} …</code><br /><code>{p.chatgpt} …</code></td>
            <td>{t('Ask an AI right here and press Enter: {{chat}} the chatbot (AI & Models), {{ai}} the agent (Claude Code), {{gpt}} ChatGPT (Codex). The answer appears below as {{answers}} lines. Change these commands above; see also Settings → Inline chat.', {
              chat: p.chat, ai: p.ai, gpt: p.chatgpt,
              answers: [p.chat, p.ai, p.chatgpt].map(answerMarker).join(' / '), interpolation: { escapeValue: false }
            })}</td>
          </tr>
          <tr>
            <td><code>%%h1/g&gt; Title</code></td>
            <td>
              {t('Comment heading. Size h1 (largest) to h5 (smallest); colour after the /:')}{' '}
              {colors.map(([code, name]) => (
                <span key={code} className={`nm-ch-color nm-ch-${code}`}><code>{code}</code> {t(name)}</span>
              ))}
              {' '}{t('Nothing after the / (%%h2/>) keeps the normal text colour.')}
            </td>
          </tr>
        </tbody>
      </table>
      <p className="muted">
        {t('A heading must start the line (only spaces before it) and needs text after the >; otherwise it stays a normal comment. The switches above turn the heading and note styling on or off.')}
      </p>
      <p className="nm-ch-sub">{t('Suggestions while typing')}</p>
      <ul>
        <li><code>%%</code> / <code>%%%</code> — {t('lists the chat commands ({{list}}), every heading marker and the %%% note. The Comment rules shortcut (Settings → Shortcuts, ⌘. by default) does the same.', { list: prefixList, interpolation: { escapeValue: false } })}</li>
        <li><code>\ref{'{'}</code>, <code>\eqref{'{'}</code>, <code>\cref{'{'}</code> … — {t('the labels of all project files.')}</li>
        <li><code>\cite{'{'}</code>, <code>\citep{'{'}</code>, <code>\citet{'{'}</code> … — {t('the keys of the project’s .bib files, also after a comma.')}</li>
        <li><code>\label{'{'}</code> — {t('a name from where it stands: fig:, tab:, eq: or sec: plus words of the caption or heading.')}</li>
        <li><code>\includegraphics{'{'}</code>, <code>\input{'{'}</code>, <code>\include{'{'}</code>, <code>\bibliography{'{'}</code> — {t('project paths, folders first; picking a folder opens its contents, so the path continues step by step.')}</li>
      </ul>
    </details>
  );
}
