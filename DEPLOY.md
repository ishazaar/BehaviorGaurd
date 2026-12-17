# Publish BehavioGuard

This project supports the local SQLite app and a Vercel Flask deployment. The public landing page on an unconfigured deployment offers browser-only enrolment, identification and anonymous practice. **The account login, admin and server-side machine learning routes require PostgreSQL and the production settings below.** Preview deployments always stay in demo mode.

## 1. Create your GitHub repository

On Windows, install [Git](https://git-scm.com/download/win), [GitHub CLI](https://cli.github.com/) and Python 3.12 if needed. Reopen your terminal after installing. Extract the ZIP and double-click **Publish-Windows.cmd**. You can also run `python publish.py` on any OS.

- Complete GitHub's own browser sign-in if prompted. Verify the displayed account.
- Press Enter to use **BehavioGuard** or type an unused name such as **BehavioGuard-ML**. Type **yes** to publish.
- The helper stages only project source files, commits to main, creates a new private personal repository, pushes it and checks the remote commit. It then opens [Vercel Import](https://vercel.com/new). It does not delete an old repository, force a push, upload a database or store tokens in the project.

**Without the helper** you can use these commands from a fresh extraction where no .git folder exists. Check the staged files before committing. Use your own Git author settings.

```powershell
gh auth login --hostname github.com --git-protocol https --web
git init -b main
git add .
git status --short
git commit -m "Build BehavioGuard for local and Vercel deployment"
gh repo create BehavioGuard --private --source=. --remote=origin --push
```

**If interrupted**, check `git status`, `git log -1` and `git remote -v` first. If there is a local commit but no remote and the original name is already taken, run only the last command with a fresh name. If the helper created the intended private repository and added it as origin but the push failed, verify its URL and run `git push -u origin main`. Do not force push over existing history.

## 2. Deploy with Vercel

1. Go to [vercel.com/new](https://vercel.com/new) and sign in. Link GitHub if prompted. Grant access only to the selected repository.
2. Choose **Import** beside your repo. Keep the root directory at the repository root. The project includes app.py, requirements.txt and vercel.json. Use the Flask preset with the default install and build settings. Do not choose a static output folder.
3. Choose **Deploy**. Open the resulting production URL. Without the settings below, the site displays **Demo mode**. The server saves no accounts or behaviour data in this mode. Consented demo profiles remain in local storage on the browser that created them. Use the same domain for every round and clear profiles on a shared computer.
4. Keep the Git connection to deploy future pushes to main. A private GitHub repository does not make the hosted URL private. Check Vercel deployment protection and access settings before inviting anyone.

## 3. Enable the full application

Use a fresh dedicated PostgreSQL database. Do not point the app at an existing shared database. The app initializes its tables automatically.

1. In the Vercel project, open Storage or Marketplace and connect a PostgreSQL provider, such as Neon. Review the provider's plan and limits before accepting. A pooled connection URL is preferred. Keep production credentials scoped to Production.
2. Open **Settings → Environment Variables**. Configure the following values for **Production** only. Store secrets in Vercel's protected settings. Never paste them into GitHub, chat, screenshots or committed files.

| Variable | Value |
| --- | --- |
| DATABASE_URL | Provider's PostgreSQL connection URL. POSTGRES_URL is also accepted if DATABASE_URL is absent. Keep the provider's TLS parameters. |
| BG_SECRET | Stable random secret of 48 or more characters. Generate locally with the command below. This signs sessions and authenticates model files. |
| BG_ADMIN_PASSWORD | Unique private passphrase of 16–128 characters for the first administrator, named **labadmin**. |
| BG_INVITE_CODE | A different random invitation code of 12–128 characters. Give this only to consenting class participants. |
| BG_HOST | Optional custom domain, such as lab.example.edu, without protocol or path. Default Vercel hostnames come from Vercel system variables. |

Generate BG_SECRET in your private terminal. Keep the output private.

```powershell
python -c "import secrets; print(secrets.token_hex(32))"
```

3. Keep Vercel system environment variables enabled. Select the production deployment and choose **Redeploy**. Open the production domain, not a preview link. You should see a sign-in page. The first request creates tables and the labadmin account. Existing admin passwords are never overwritten by redeployment. Keep the initial password in your password manager.
4. Check the admin dashboard, then sign out. Test registration with the invite code and follow README.md to collect samples and train models. Participants must explicitly consent. No laptop data is migrated.
5. Reopen the production domain and confirm the same progress is present. Losing or changing BG_SECRET invalidates existing signed models and cookies. Retrain verifiers under the new key if you intentionally rotated it.

## 4. Verify and troubleshoot

- If the production page still shows demo mode, check the deployment environment, the database URL and the three distinct settings. Redeploy after changing them. A preview URL never enables sign-in.
- For a database unavailable message check provider availability, URL parameters, TLS, schema privileges and connection limits. Do not share raw connection strings. This app needs permission to create tables, indexes and sequences in a dedicated database.
- Review the Vercel build log if deployment fails. Check Flask framework detection, repository root and Python 3.12. The project's .vercelignore excludes local data, tests and Windows tools.
- Run `python -m unittest discover -s tests -v` in the local virtual environment. For the optional PostgreSQL test, install pgserver==0.1.4 in a non-root Linux test environment. It starts and removes a dedicated test database on the loopback interface.
- For classroom use only. Browser feature values can be forged. Use pseudonyms and a unique test password. Protect hosted data and provider backups, supervise enrolment, and delete project data when the study ends. Sign-in alerts are in-app. The desktop reset command operates on local data only.

## References

[GitHub CLI repository creation](https://cli.github.com/manual/gh_repo_create) · [Flask on Vercel](https://vercel.com/docs/frameworks/backend/flask) · [Vercel filesystem limits](https://vercel.com/docs/functions/runtimes#file-system-support) · [Postgres integrations](https://vercel.com/docs/postgres)
