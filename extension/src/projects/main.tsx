import { createRoot } from 'react-dom/client';
import '../ui/base.css';
import './projects.css';
import { ProjectsApp } from './App';

createRoot(document.getElementById('root')!).render(<ProjectsApp />);
