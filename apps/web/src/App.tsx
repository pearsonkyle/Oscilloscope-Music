import { useEffect, useState } from 'react';
import { PAGES, setPage, useStore, type PageId } from './state/store';
import { LayersPage } from './pages/LayersPage';
import { StemsPage } from './pages/StemsPage';
import { ImportPage, Placeholder } from './pages/ImportPage';
import { AssistantPanel } from './assistant/AssistantPanel';
import { registerWebMcp } from './webmcp';

const LABEL: Record<PageId, string> = {
  import: 'Import', stems: 'Stems', layers: 'Layers', scene: 'Scene', sequencer: 'Sequencer', story: 'Story', render: 'Render', export: 'Export',
};

function Page({ page }: { page: PageId }) {
  switch (page) {
    case 'layers':
      return <LayersPage />;
    case 'stems':
      return <StemsPage />;
    case 'import':
      return <ImportPage />;
    case 'scene':
    case 'sequencer':
    case 'story':
      return <Placeholder title={LABEL[page]} phase="Phase 2" />;
    default:
      return <Placeholder title={LABEL[page]} phase="Phase 1–3" />;
  }
}

const fromHash = (): PageId => {
  const h = location.hash.replace('#/', '') as PageId;
  return PAGES.includes(h) ? h : 'layers';
};

export function App() {
  const page = useStore((s) => s.page);
  const [assistant, setAssistant] = useState(true);

  useEffect(() => {
    setPage(fromHash());
    const on = () => setPage(fromHash());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    if (location.hash !== `#/${page}`) history.replaceState(null, '', `#/${page}`);
    registerWebMcp(page);
  }, [page]);

  return (
    <div className="app">
      <header className="sitebar">
        <span className="brand">PHOSPHOR</span>
        <nav aria-label="Pages">
          {PAGES.map((p) => (
            <button key={p} aria-current={p === page ? 'page' : undefined} onClick={() => setPage(p)}>
              {LABEL[p]}
            </button>
          ))}
        </nav>
        <button onClick={() => setAssistant(!assistant)} aria-pressed={assistant} data-testid="assistant-toggle">
          ✦ Assistant
        </button>
      </header>
      <div className="main">
        <main className="page">
          <Page page={page} />
        </main>
        {assistant && <AssistantPanel onClose={() => setAssistant(false)} />}
      </div>
    </div>
  );
}
