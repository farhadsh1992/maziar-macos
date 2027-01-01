// Maziar: the insert bar's menus (Section, Format, List, Equation, Insert). The commands are in latex/commandMenus.ts.
import { useTranslation } from 'react-i18next';
import { LATEX_MENUS, type LatexCommand, type LatexMenuId } from '../latex/commandMenus';
import { IconChevronDown, IconFormat, IconInsert, IconList, IconSection, IconSigma } from './icons';

const MENUS: { id: LatexMenuId; name: string; icon: typeof IconList; tip: string }[] = [
  { id: 'section', name: 'Section', icon: IconSection, tip: 'Chapters, sections, table of contents, bibliography' },
  { id: 'format', name: 'Format', icon: IconFormat, tip: 'Text style, colour, size, alignment, space' },
  { id: 'list', name: 'List', icon: IconList, tip: 'Lists' },
  { id: 'equation', name: 'Equation', icon: IconSigma, tip: 'Equations, symbols, theorems, algorithms' },
  { id: 'insert', name: 'Insert', icon: IconInsert, tip: 'Figure, table, listing, citation, reference, label' }
];

export function LatexCommandMenus({ open, setOpen, disabled, onCommand }: {
  open: string;
  setOpen: (id: string) => void;
  disabled: boolean;
  onCommand: (command: LatexCommand) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {MENUS.map(({ id, name, icon: Icon, tip }) => (
        <div className="nm-menu" key={id}>
          <button className="nm-icon-btn" onClick={() => setOpen(open === id ? '' : id)} aria-haspopup="menu"
            aria-expanded={open === id} aria-label={t(name)} title={t(tip)}>
            <Icon size={15} /> <span className="nm-command-name">{t(name)}</span> <IconChevronDown size={13} />
          </button>
          {open === id && (
            <>
              <div className="nm-menu-backdrop" onClick={() => setOpen('')} />
              <div className="nm-menu-list left nm-command-menu" role="menu" onClick={() => setOpen('')}>
                {LATEX_MENUS[id].map((group, index) => (
                  <div key={group.title ?? index} role="group" aria-label={group.title && t(group.title)}>
                    {group.title && <div className="nm-menu-label">{t(group.title)}</div>}
                    <div className={group.grid ? 'nm-command-grid' : 'nm-command-group'}>
                      {group.commands.map((command) => (
                        <button key={command.label} className="nm-menu-item" role="menuitem" disabled={disabled}
                          title={command.needs && `${t('Needs')}: ${command.needs}`} onClick={() => onCommand(command)}>
                          <span>{t(command.label)}</span>
                          {command.needs && <span className="nm-command-needs">{command.needs}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      ))}
    </>
  );
}
