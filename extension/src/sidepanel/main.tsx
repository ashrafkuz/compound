import { createRoot } from 'react-dom/client';
import '../ui/base.css';
import { Wordmark } from '../ui/Wordmark';

// Placeholder until milestone 7 builds the doc view.
function SidePanel() {
  return (
    <main style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <Wordmark width={88} />
      <p className="secondary" style={{ margin: 0 }}>
        Nothing useful for this doc yet. Compound will stay quiet until it finds something.
      </p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<SidePanel />);
