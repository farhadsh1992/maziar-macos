import { useTranslation } from 'react-i18next';

// Settings → "Overleaf & GitHub sync": a description of the planned feature only — nothing here is active yet.
// The plans are in docs/github_sync.md and docs/ovearleaf_sync.md; replace this with the real controls then.
export default function GitSyncInfo() {
  const { t } = useTranslation();
  return (
    <fieldset className="nm-ai-settings nm-git-sync-info">
      <legend>{t('Overleaf & GitHub sync')} <span className="nm-soon">{t('Not active yet')}</span></legend>
      <p className="muted">{t('Planned for a coming version. Nothing below works yet; it shows what is coming and how to prepare.')}</p>

      <details>
        <summary>{t('GitHub: a Git address for every project')}</summary>
        <ul>
          <li>{t('Connect your GitHub account once here, then turn GitHub on for any project.')}</li>
          <li>{t('Every project gets its own Git repository, wherever the project folder is (this computer, another folder or Google Drive).')}</li>
          <li>{t('Numenor creates the GitHub repository for you, private or public, and pushes after every save.')}</li>
          <li>{t('When you create or upload a project, Numenor asks: keep it on GitHub too? Private / Public / Not now.')}</li>
          <li>{t('A public repository shows everything, including % comments, %%% notes and inline chat (%%ai: …) conversations.')}</li>
        </ul>
      </details>

      <details>
        <summary>{t('Working with someone who uses Overleaf')}</summary>
        <p>{t('Overleaf has no live link to other editors, so the files are synced instead (a few seconds to a few minutes behind). Two ways:')}</p>
        <p><strong>{t('1. Overleaf Git (direct)')}</strong></p>
        <ul>
          <li>{t('Needs a paid (premium) Overleaf plan.')}</li>
          <li>{t('In Overleaf: Account Settings → Git integration → generate a Git token.')}</li>
          <li>{t('In Numenor: paste the Overleaf project link (https://www.overleaf.com/project/…) and the token. Numenor uses the project’s Git address https://git.overleaf.com/<project-id>, pulls Overleaf’s changes and pushes yours.')}</li>
        </ul>
        <p><strong>{t('2. Through GitHub')}</strong></p>
        <ul>
          <li>{t('In Overleaf (premium): Menu → Sync → GitHub → link the project to a GitHub repository.')}</li>
          <li>{t('In Numenor: turn on GitHub for the project with that same repository.')}</li>
          <li>{t('Overleaf does not sync with GitHub by itself: someone in Overleaf presses “Pull GitHub changes into Overleaf” and “Push Overleaf changes to GitHub”.')}</li>
        </ul>
        <p className="muted">{t('Without a paid Overleaf plan: download the project from Overleaf as a zip, upload it to Numenor, and upload changed files back to Overleaf by hand.')}</p>
      </details>

      <details>
        <summary>{t('Starting in the middle of a project')}</summary>
        <ul>
          <li>{t('The work is in Overleaf: Numenor will import it from Overleaf as a new project, then keep both in step.')}</li>
          <li>{t('The work is in Numenor: create an empty Overleaf project, connect it, and Numenor sends your files (you choose which main.tex to keep).')}</li>
          <li>{t('Both have work: Numenor lists the files that differ and you choose per file; the version you don’t choose is kept in History.')}</li>
          <li>{t('GitHub on an existing project: the first commit is the project as it is now (optionally with Numenor’s edit history).')}</li>
          <li>{t('If both sides change the same lines, nothing is overwritten: Numenor asks Compare / Keep mine / Keep theirs.')}</li>
        </ul>
      </details>
    </fieldset>
  );
}
