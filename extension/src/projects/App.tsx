// Phase 2's "web app" screens, as a full-page extension page (projects.html) opened in a tab.
// Same build and the same Compound session as the side panel; no hosted site.
// Hash routes: #/projects, #/projects/new, #/projects/:id, #/projects/:id/r/:requirementId,
// #/projects/:id/compare/:recommendationId.
import { useEffect, useState } from 'react';
import { send } from '../shared/messages';
import { type Route, parseRoute, routeHash } from '../shared/projects';
import { useCompoundState } from '../ui/useStorage';
import { Wordmark } from '../ui/Wordmark';
import { ComparePage } from './ComparePage';
import { ListPage } from './ListPage';
import { NewPage } from './NewPage';
import { ProjectPage } from './ProjectPage';

export function useRoute(): [Route, (r: Route) => void] {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseRoute(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = (r: Route) => {
    const h = routeHash(r);
    if (location.hash !== h) location.hash = h;
    else setRoute(r);
  };
  return [route, go];
}

export function ProjectsApp() {
  const { auth, loaded } = useCompoundState();
  const [route, go] = useRoute();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = route.name === 'new' ? 'compound: new project' : 'compound: projects';
  }, [route.name]);

  let body;
  if (!loaded) body = <div className="state" role="status"><span className="spinner" aria-hidden="true" /><p style={{ margin: 0 }} className="secondary">loading.</p></div>;
  else if (auth.status !== 'connected') {
    body = (
      <div className="page-narrow">
        <div className="state" role="status">
          <p style={{ margin: 0 }}>{auth.status === 'needs_reconnect' ? 'your compound sign-in has ended. reconnect google to see your projects.' : 'connect google to start a project. compound looks through your drive for past work that fits it.'}</p>
        </div>
        <button
          className="btn btn-primary"
          disabled={busy || auth.status === 'connecting'}
          onClick={async () => {
            setBusy(true);
            try {
              await send({ type: 'auth/connect' });
            } finally {
              setBusy(false);
            }
          }}
        >
          {auth.status === 'needs_reconnect' ? 'reconnect google' : 'connect google'}
        </button>
      </div>
    );
  } else {
    switch (route.name) {
      case 'list':
        body = <ListPage go={go} />;
        break;
      case 'new':
        body = <NewPage go={go} docId={route.docId} />;
        break;
      case 'project':
        body = <ProjectPage key={route.id} id={route.id} requirementId={route.requirementId} go={go} />;
        break;
      case 'compare':
        body = <ComparePage key={route.recommendationId} id={route.id} recommendationId={route.recommendationId} go={go} />;
        break;
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <a href="#/projects" className="topbar-home" aria-label="compound projects">
          <Wordmark width={96} />
        </a>
        {auth.status === 'connected' && (
          <nav className="topbar-nav" aria-label="projects">
            <a href="#/projects" className={route.name === 'list' ? 'nav-link nav-on' : 'nav-link'} aria-current={route.name === 'list' ? 'page' : undefined}>projects</a>
            <a href="#/projects/new" className={route.name === 'new' ? 'nav-link nav-on' : 'nav-link'} aria-current={route.name === 'new' ? 'page' : undefined}>new project</a>
          </nav>
        )}
        {auth.email && <span className="caption secondary topbar-email">{auth.email}</span>}
      </header>
      <main className="content">{body}</main>
    </div>
  );
}
