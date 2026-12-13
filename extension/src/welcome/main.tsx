import { createRoot } from 'react-dom/client';
import '../ui/base.css';
import './welcome.css';
import { Welcome } from './Welcome';

createRoot(document.getElementById('root')!).render(<Welcome />);
