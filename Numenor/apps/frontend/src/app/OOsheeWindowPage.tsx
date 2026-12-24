// OO-shee in its own window (/ooshee-window/:projectId). Opened by the editor or the PDF window when Settings → OO-shee
// → Appearance → "Open OO-shee in" is "A separate window", or by ⧉ in the panel. There is no editor here: OO-shee
// reaches the editor window through the BroadcastChannel bridge (ooshee/bridge.ts remoteBridge), like the PDF window's
// OO-shee, and gets the requests that would otherwise open the panel through serveRequests. It closes with the window
// that opened it.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useCloseWithOpener } from './closeWithOpener';
import OOshee from './ooshee/OOshee';
import { remoteBridge } from './ooshee/bridge';

export default function OOsheeWindowPage() {
  const { projectId = '' } = useParams();
  const bridge = useMemo(() => remoteBridge(projectId), [projectId]);
  const [orphan, setOrphan] = useState(false);
  const markOrphan = useCallback(() => setOrphan(true), []);
  useCloseWithOpener(markOrphan);

  useEffect(() => {
    document.title = 'OO-shee';
    fetch('/api/projects').then((res) => res.json()).then((data) => {
      const list = Array.isArray(data) ? data : data?.projects || [];
      const name = list.find((item: { id: string; name?: string }) => item.id === projectId)?.name;
      if (name) document.title = `OO-shee — ${name}`;
    }).catch(() => {});
  }, [projectId]);

  return (
    <main className="oo-window-page">
      {orphan && <div className="oo-window-orphan">The editor window was closed. Open OO-shee again from the editor.</div>}
      {projectId && <OOshee projectId={projectId} bridge={bridge} place="window" enabled={!orphan} />}
    </main>
  );
}
