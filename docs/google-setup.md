# Google setup for the private trial

This connects Compound to Google so testers can sign in. It takes about 15 minutes and costs nothing.
You do it once. Google's console moves buttons around now and then; if a label below doesn't match,
look for the closest one and tell Claude Code what you see.

Compound's extension ID is pinned by the `key` in `extension/manifest.base.json`, so it is the same on
every computer:

```
bjaglgnbdhehinkophjalcihimeofann
```

(Check it any time with `npm run extension-id -w extension`.)

## 1. Create a Google Cloud project

1. Go to https://console.cloud.google.com and sign in with a **personal Gmail account**. Check the account
   picture at the top right. Berkeley accounts cannot create projects outside the berkeley.edu organisation
   ("You do not have the required resourcemanager.projects.create permission"), and a project under that
   organisation would be controlled by Berkeley IT. Your Berkeley account can still use Compound as a test user.
   If you see "Google Cloud access blocked", Google needs 2-step verification on the account first:
   click **Enable MFA**, turn on 2-Step Verification, then come back and refresh after a few minutes.
2. Ignore the "$300 free trial" offer. Compound needs no billing account.
3. Click **Select a project** at the top left, then **New project**.
4. Name it `Compound`. Organization: **No organization** (or none shown). Click **Create**, then select the new project.

## 2. Turn on the Drive API

1. Open the menu (top left) > **APIs & Services** > **Library**.
2. Search for **Google Drive API**, open it, click **Enable**.
3. Go back to the Library, search for **Google Docs API**, open it, click **Enable**. Milestone 3 uses it to read the open doc.

## 3. Set up the consent screen (Testing mode)

1. Menu > **APIs & Services** > **OAuth consent screen**. Newer consoles call this **Google Auth Platform**; click **Get started** if asked.
2. App name: `Compound`. User support email: yours.
3. Audience / user type: **External**. (Internal only appears for Workspace accounts, and Berkeley's isn't ours to configure.)
4. Contact email: yours. Agree to the policy and click **Create** (or **Save and continue**).
5. **Data access** (or **Scopes**): click **Add or remove scopes** and add:
   - `openid`
   - `.../auth/userinfo.email`
   - `.../auth/drive.readonly` (listed under Google Drive API as a *restricted* scope; that's expected)
   - `.../auth/drive.file` (for the project starting draft; *non-sensitive*: Compound can only edit files it created)
   Save.
6. **Audience** (or **Test users**): make sure publishing status says **Testing**. Do **not** click "Publish app".
   Click **Add users** and add each tester's Google email, including your own. Up to 100.

## 4. Create the OAuth client (Web application)

Compound signs in through Google's own window (`chrome.identity.launchWebAuthFlow`), so a student can
link several Google accounts (school and personal), not only the one Chrome is signed into. That needs a
**Web application** client; its secret stays on the server.

1. **Google Auth Platform** > **Clients** (or **APIs & Services** > **Credentials**) > **Create client** (or **Create credentials** > **OAuth client ID**).
2. Application type: **Web application**.
3. Name: `Compound web sign-in`.
4. **Authorized JavaScript origins**: leave empty.
5. **Authorized redirect URIs** > **Add URI**: `https://bjaglgnbdhehinkophjalcihimeofann.chromiumapp.org/`
   (with the trailing slash; this is the pinned extension ID).
6. Click **Create**. Copy the **Client ID** (ends in `.apps.googleusercontent.com`, not a secret) and the
   **Client secret** (a secret: it goes only into Supabase secrets, never into chat, the repo or the extension).
   If **Use this client for an AI-powered agent** is shown, leave it unticked.

The earlier **Chrome extension** client is no longer used by the extension; you can delete it once the new
sign-in works.

## 5. Put the client ID into the build

Add the Web client ID to `extension/.env` (copy `extension/.env.example`):

```bash
echo "COMPOUND_WEB_CLIENT_ID=<web client ID>" >> extension/.env
```

Then `npm run build`. The client secret goes into Supabase as `GOOGLE_WEB_CLIENT_SECRET` (see
`docs/backend-setup.md`).

**Testing mode note:** while the app is in Testing mode, Google expires refresh tokens after 7 days. The
popup then marks the account with **Reconnect**; one click signs it back in. Publishing (and, for
`drive.readonly`, Google's verification) removes the 7-day limit.

## What testers will see

- **"Google hasn't verified this app."** Expected in Testing mode. The tester clicks **Continue** (on some
  screens: **Advanced** > **Go to Compound (unsafe)**). Only people on the test-user list get this far;
  everyone else is blocked.
- **A checkbox for Drive access.** Testers must leave it ticked. If they untick it, the popup says
  "Drive access is off" and offers Reconnect Google.
- **Sign-in expiring after 7 days.** In Testing mode Google ends the grant after about a week. The popup
  then shows "Compound has stopped" with **Reconnect Google**. One click fixes it.
- **Which Google account is used.** Chrome signs in with the account the Chrome profile is synced to
  (or, if none, the first Google account signed in on the web). A tester whose Chrome profile uses a
  personal Gmail but whose coursework is on their Berkeley account should use a Chrome profile for the
  Berkeley account.

## Known risk: Berkeley accounts

UC Berkeley's Google Workspace admins can block third-party apps that ask for restricted scopes such as
`drive.readonly`. If a tester with an `@berkeley.edu` account gets "This app is blocked" or
"Access blocked: your institution's admin...", that is Berkeley's setting, not a Compound bug. Test this
with your own Berkeley account first. The workaround for the trial is a personal Gmail account
with the coursework shared or copied into it.

## Later: public launch (do not do now)

Public release means switching to the `drive.file` scope with Google's file picker, which avoids the paid
yearly security assessment that `drive.readonly` needs once an app is published. All Drive access will sit
behind `extension/src/sources/drive.ts` (milestone 2) so that switch is contained.

## Adding the starting-draft permission (existing setup, Dec 2026)

The project **build my starting draft** button creates a new Google Doc, which needs one more scope,
`https://www.googleapis.com/auth/drive.file`. It is a *non-sensitive* scope: Compound can create files
and edit only the files it created, never your other docs. Students are asked for it only the first time
they build a draft (incremental consent); nobody has to reconnect before that.

On the GCP project (`compound1`):

1. Menu > **Google Auth Platform** (or **APIs & Services** > **OAuth consent screen**) > **Data access**.
2. Click **Add or remove scopes**.
3. In the filter box type `drive.file`, tick **`.../auth/drive.file`** (Google Drive API, "See, edit,
   create, and delete only the specific Google Drive files you use with this app"), click **Update**.
4. Click **Save** at the bottom of the Data access page.

Nothing else changes: the Drive API is already enabled (the doc is created through Drive's upload,
which converts HTML into a Google Doc), and the Web client and redirect URI stay the same. In Testing
mode Google may still allow the scope if you skip this, but declaring it keeps the consent screen and
any later verification accurate. School accounts that blocked nothing so far should allow it too, since
it is non-sensitive; if a Berkeley account shows "This app is blocked" on the draft permission, the
student can still use everything else and build the draft from a personal account linked to Compound.
