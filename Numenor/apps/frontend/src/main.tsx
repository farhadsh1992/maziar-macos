// Must run before the modules below read localStorage (i18n reads the interface language on import).
import './storageMigration';
import { loadUISettings } from './uiSettings';

// The saved preferences (uiSettings.ts) are put in localStorage first; the app itself loads after that.
void loadUISettings().finally(() => import('./boot'));
