"""First publication from the extracted source archive. No stored credentials."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import webbrowser

ROOT = Path(__file__).resolve().parent


def run(*args, capture=False):
    result = subprocess.run(args, cwd=ROOT, text=True, check=True,
                            stdout=subprocess.PIPE if capture else None)
    return result.stdout.strip() if capture else None


def main():
    if not shutil.which("git") or not shutil.which("gh"):
        sys.exit("Install Git and GitHub CLI first, then reopen this launcher. See DEPLOY.md.")
    if (ROOT / ".git").exists() or (ROOT / ".vercel").exists():
        sys.exit("Already linked or initialized. See DEPLOY.md to resume without overwriting a repository.")
    if subprocess.call(["gh","auth","status","--hostname","github.com"],
                       stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL):
        run("gh","auth","login","--hostname","github.com","--git-protocol","https","--web")
    account=json.loads(run("gh","api","--hostname","github.com","user",capture=True))
    owner=account["login"]
    if not re.fullmatch(r"[a-zA-Z0-9-]+",owner):
        sys.exit("Unsupported account name. Publish manually with the steps in DEPLOY.md.")
    name=input("New private repository name [BehavioGuard]: ").strip() or "BehavioGuard"
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}",name):
        sys.exit("Use letters, digits, underscores or hyphens. Begin with a letter or number.")
    target=owner+"/"+name
    print(f"This will create a new private repository at https://github.com/{target}.")
    print("Existing repositories are never deleted or overwritten. Close this window to cancel.")
    if input("Type yes to publish this project: ").strip().lower()!="yes":
        return
    files = [".gitignore",".python-version",".vercelignore","README.md","DEPLOY.md",
             "Start-Windows.cmd","Publish-Windows.cmd","app.py","postgres.py","postgres.sql",
             "learning.py","start.py","requirements.txt","schema.sql","vercel.json","publish.py",
             "tests/test_app.py","tests/test_cloud.py","static/brand.svg","static/icons.svg",
             "hybrid.py","static/hybrid.js","static/recognise.js","tests/test_hybrid.py",
             "static/identifier.js","static/people.js","static/people.css","tests/identifier.test.js",
             "static/ICON-LICENSE.txt","static/lab.js","static/style.css","static/ui.js"]
    for folder,pattern in [("templates","*.html"),("static/fonts","*.ttf"),("static/fonts","*-LICENSE.txt")]:
        files.extend(p.relative_to(ROOT).as_posix() for p in (ROOT/folder).glob(pattern))
    if any(not (ROOT/f).is_file() or (ROOT/f).is_symlink() or ROOT not in (ROOT/f).resolve().parents
           for f in files):
        sys.exit("Incomplete source archive. Re-extract the original ZIP.")
    run("git","init","-b","main")
    run("git","config","--local","user.name",owner)
    run("git","config","--local","user.email",f"{int(account['id'])}+{owner}@users.noreply.github.com")
    run("git","config","--local","credential.https://github.com.helper","")
    run("git","config","--local","--add","credential.https://github.com.helper","!gh auth git-credential")
    run("git","add","--",*sorted(files))
    run("git","commit","-m","Build BehavioGuard with Flask, behavioural verification and Vercel support")
    run("gh","repo","create",target,"--private","--source=.","--remote=origin","--push",
        "--description","Behavioural verification with keystroke and mouse dynamics, Flask, Random Forest and SVM")
    local=run("git","rev-parse","HEAD",capture=True)
    remote=run("git","ls-remote","origin","refs/heads/main",capture=True)
    if not remote.startswith(local+"\t"):
        sys.exit("Could not confirm the pushed commit. Check GitHub before retrying.")
    print(f"Verified https://github.com/{target} on main, commit {local[:12]}.")
    print("Opening Vercel. Select this repository, keep the project root, and choose Deploy.")
    print("Follow DEPLOY.md to connect PostgreSQL and enable account features.")
    webbrowser.open("https://vercel.com/new")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as exc:
        sys.exit(f"{exc.cmd[0]} stopped with code {exc.returncode}. See DEPLOY.md for recovery.")
    except (KeyboardInterrupt,EOFError):
        sys.exit("Stopped.")
