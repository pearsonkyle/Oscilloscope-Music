import { useEffect, useState } from 'react';
import { PAGES, pageFromHash as fromHash, setPage, useStore, type PageId } from './state/store';
import { LayersPage } from './pages/LayersPage';
import { ImportPage, Placeholder } from './pages/ImportPage';
import { registerWebMcp } from './webmcp';
import { useDeferred } from './components/deferred';

// Split off code that isn't needed for first paint (phones especially): the stem
// splitter (ONNX glue) and the assistant (markdown + DOMPurify).
const exportComponent = () => import('./pages/ExportPage').then((m) => m.ExportPage);
const storyComponent = () => import('./pages/StoryPage').then((m) => m.StoryPage);
const sceneComponent = () => import('./pages/ScenePage').then((m) => m.ScenePage);
const sequencerComponent = () => import('./pages/SequencerPage').then((m) => m.SequencerPage);
const stemsComponent = () => import('./pages/StemsPage').then((m) => m.StemsPage);
const loadAssistant = () => import('./assistant/AssistantWindow');
const assistantComponent = () => loadAssistant().then((m) => m.AssistantWindow);
// The assistant starts minimized; fetch it when the browser is idle so the first open is instant.
const idle = (globalThis as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 2000));
idle(() => void loadAssistant());

const LABEL: Record<PageId, string> = {
  import: 'Import', stems: 'Stems', layers: 'Layers', scene: 'Scene', sequencer: 'Sequencer', story: 'Story', render: 'Render', export: 'Export',
};

function Page({ page }: { page: PageId }) {
  const StemsPage = useDeferred(stemsComponent, page === 'stems');
  const ExportPage = useDeferred(exportComponent, page === 'export');
  const StoryPage = useDeferred(storyComponent, page === 'story');
  const SequencerPage = useDeferred(sequencerComponent, page === 'sequencer');
  const ScenePage = useDeferred(sceneComponent, page === 'scene');
  switch (page) {
    case 'layers':
      return <LayersPage />;
    case 'stems':
      return StemsPage ? <StemsPage /> : <p className="center-page dim">Loading…</p>;
    case 'export':
      return ExportPage ? <ExportPage /> : <p className="center-page dim">Loading…</p>;
    case 'import':
      return <ImportPage />;
    case 'story':
      return StoryPage ? <StoryPage /> : <p className="center-page dim">Loading…</p>;
    case 'sequencer':
      return SequencerPage ? <SequencerPage /> : <p className="center-page dim">Loading…</p>;
    case 'scene':
      return ScenePage ? <ScenePage /> : <p className="center-page dim">Loading…</p>;
    default:
      return <Placeholder title={LABEL[page]} phase="Phase 1–3" />;
  }
}


export function App() {
  const page = useStore((s) => s.page);
  const [assistant, setAssistant] = useState(false);
  // Mount on first open, then keep it mounted (hidden) so the conversation survives minimizing.
  const [opened, setOpened] = useState(false);
  const AssistantWindow = useDeferred(assistantComponent, opened);
  const openAssistant = (v: boolean) => {
    setAssistant(v);
    if (v) setOpened(true);
  };

  useEffect(() => {
    setPage(fromHash());
    const on = () => setPage(fromHash());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    if (location.hash !== `#/${page}`) history.replaceState(null, '', `#/${page}`);
    registerWebMcp(page);
    // On a phone the page tabs scroll sideways: keep the current one in view.
    document.querySelector('.sitebar nav [aria-current="page"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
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
      </header>
      <div className="main">
        <main className="page">
          <Page page={page} />
        </main>
      </div>
      {AssistantWindow && <AssistantWindow open={assistant} onClose={() => openAssistant(false)} />}
      {!assistant && (
        <button className="assistant-launcher" autoFocus={opened} onPointerDown={() => void loadAssistant()} onClick={() => openAssistant(true)} aria-label="Open assistant" aria-expanded={false} data-testid="assistant-toggle">
          ✦<span className="label"> Ask</span>
        </button>
      )}
    </div>
  );
}
