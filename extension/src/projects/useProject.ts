import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '../background/api';
import type { ProjectView } from '../shared/projects';

/** Loads one project and applies every server answer that returns the project again. */
export function useProject(id: string) {
  const [view, setView] = useState<ProjectView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await api<ProjectView>(`/projects/${id}`));
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
      else setError(messageOf(e));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Sends a change; the server answers with the whole project, so totals are always the server's. */
  const act = useCallback(async (path: string, init: { method?: string; body?: unknown } = {}) => {
    setSaving(true);
    try {
      const next = await api<ProjectView>(path, { method: init.method ?? 'POST', body: init.body });
      setView(next);
      setError(null);
      return next;
    } catch (e) {
      setError(messageOf(e));
      return null;
    } finally {
      setSaving(false);
    }
  }, []);

  return { view, setView, error, setError, notFound, saving, load, act };
}

export function messageOf(e: unknown): string {
  if (e instanceof ApiError) return e.status === 0 || e.status >= 500 ? (e.message.startsWith('Server returned') ? 'something went wrong on the server. try again.' : e.message) : e.message;
  if (e instanceof TypeError) return "you're offline, or the server can't be reached. try again.";
  return 'something went wrong. try again.';
}

export const shortDate = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
};
