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
   Save.
6. **Audience** (or **Test users**): make sure publishing status says **Testing**. Do **not** click "Publish app".
   Click **Add users** and add each tester's Google email, including your own. Up to 100.

## 4. Create the OAuth client

1. **APIs & Services** > **Credentials** (or **Google Auth Platform** > **Clients**) > **Create credentials** > **OAuth client ID**.
2. Application type: **Chrome extension**.
3. Name: `Compound extension`.
4. Item ID: `bjaglgnbdhehinkophjalcihimeofann`
5. Click **Create**. Copy the **Client ID**. It ends in `.apps.googleusercontent.com`. It is not a secret.

## 5. Put the client ID into the build

The trial project's client ID is already in `extension/manifest.base.json`, so a normal
`npm run build` uses it. To build against a different Cloud project, copy `extension/.env.example` to
`extension/.env` and set `COMPOUND_OAUTH_CLIENT_ID`.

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
