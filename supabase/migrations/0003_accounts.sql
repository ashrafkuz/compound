-- Multiple Google accounts per Compound user, and Compound's own sessions.
-- Sign-in moves to the server: the extension sends an authorization code, the server keeps the
-- refresh token (encrypted with TOKEN_ENCRYPTION_KEY) and gives the extension a session token.

create table google_accounts (
  sub text primary key,                -- Google account ID
  owner text not null references users(id) on delete cascade,
  email text not null,
  refresh_token_enc text not null,     -- AES-GCM "iv.ciphertext", base64; never logged
  scopes text not null,
  needs_reconnect boolean not null default false,
  created_at timestamptz not null default now()
);
create index google_accounts_owner_idx on google_accounts (owner);

create table sessions (
  token_hash text primary key,         -- SHA-256 of the session token; the token itself is never stored
  owner text not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);
create index sessions_owner_idx on sessions (owner);

-- Which linked account a document was read through. Rows from before this migration were read with
-- the user's own Google account, whose ID is the user ID.
alter table documents add column account_sub text;
update documents set account_sub = owner where account_sub is null;
alter table documents alter column account_sub set not null;
create index documents_owner_account_idx on documents (owner, account_sub);

-- Same access rules as 0001: RLS on with no policies; only the service role (the api function) reads or writes.
alter table google_accounts enable row level security;
alter table sessions enable row level security;
revoke all on google_accounts, sessions from anon, authenticated;
grant select, insert, update, delete on google_accounts, sessions to service_role;
