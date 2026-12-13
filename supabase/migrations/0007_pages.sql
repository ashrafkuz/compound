-- Pages besides Google Docs: Canvas, Word on the web, Notion, Overleaf and sites the student adds.
--
-- A page is named by a key the extension makes: "page_" and 40 hex characters of SHA-256 of its
-- normalized address. The address itself is not stored. Pages reuse the doc tables:
--   doc_snapshots.doc_id, matches.doc_id and brief_checks.doc_id hold the page key.
-- A page is read in the browser, not through a Google account, so its snapshot has no account.
-- A project can start from a page's text (a Canvas assignment): brief_kind 'page', text kept like an upload.

alter table doc_snapshots alter column account_sub drop not null;

alter table projects drop constraint if exists projects_brief_kind_check;
alter table projects add constraint projects_brief_kind_check
  check (brief_kind in ('doc', 'upload', 'paste', 'description', 'page'));
