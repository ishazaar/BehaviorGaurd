"""BehavioGuard classroom application. Run with python app.py."""
import csv
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import sqlite3
import time
import threading
from datetime import datetime, timezone
from functools import wraps
from pathlib import Path

import click
from flask import (Flask, Response, abort, flash, g, jsonify, redirect, render_template,
                   request, session, url_for)
from werkzeug.security import check_password_hash, generate_password_hash
import learning as ml

ROOT = Path(__file__).resolve().parent
NAME = re.compile(r"[a-zA-Z][a-zA-Z0-9_]{2,29}")


def now():
    return int(time.time())


def db():
    if "db" not in g:
        from flask import current_app
        if current_app.config.get("PG_URL"):
            from postgres import Connection
            g.db = Connection(current_app.config["PG_URL"])
            return g.db
        g.db = sqlite3.connect(current_app.config["DATABASE"], timeout=15, isolation_level=None)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


def sql(statement, params=()):
    return db().execute(statement, params)


def one(statement, params=()):
    return sql(statement, params).fetchone()


def record(uid, label, alert=False, risk=None, forest=None, margin=None):
    sql("INSERT INTO events(uid,label,created,alert,risk,forest,margin) VALUES(?,?,?,?,?,?,?)",
        (uid, label, now(), int(alert), risk, forest, margin))


def begin_session(uid, stage):
    if session.get("sid"):
        sql("DELETE FROM sessions WHERE sid=?", (session["sid"],))
    session.clear()
    token = secrets.token_hex(32)
    session.update(sid=token, csrf=secrets.token_urlsafe(32))
    sql("INSERT INTO sessions(sid,uid,stage,expires,batch) VALUES (?,?,?,?,?)",
        (token, uid, stage, now() + (600 if stage == "pending" else 3600), secrets.token_hex(12)))


def require(role):
    def wrap(fn):
        @wraps(fn)
        def protected(*args, **kwargs):
            if not g.user:
                return redirect(url_for("login"))
            if g.user["stage"] == "pending":
                return redirect(url_for("verify"))
            if role == "admin" and not g.user["admin"]:
                abort(403)
            if role == "student" and g.user["admin"]:
                abort(403)
            return fn(*args, **kwargs)
        return protected
    return wrap


def progress(uid):
    rows = sql("SELECT batch,count(*) AS n FROM samples WHERE uid=? GROUP BY batch", (uid,)).fetchall()
    finished = sum(r["n"] >= ml.SAMPLES_PER_ROUND for r in rows)
    return dict(count=sum(r["n"] for r in rows), finished=finished,
                eligible=finished >= ml.MIN_ROUNDS,
                current=next((r["n"] for r in rows if g.user and r["batch"] == g.user["batch"]), 0))


def invalidate(uid):
    # Deleting a participant must also remove dependent trained models.
    ids = [r[0] for r in sql("SELECT model FROM contributors WHERE participant=?", (uid,))]
    for target in ids:
        sql("DELETE FROM models WHERE uid=?", (target,))
        sql("DELETE FROM sessions WHERE uid=?", (target,))
        record(target, "Training data withdrawn. Administrator review required", True)
    sql("DELETE FROM samples WHERE uid=?", (uid,))
    sql("UPDATE users SET consent=NULL, protected=0 WHERE id=?", (uid,))
    sql("DELETE FROM sessions WHERE uid=?", (uid,))


def create_app(folder=None, testing=False, cloud=False):
    app = Flask(__name__)
    pg_url = None
    demo = False
    invite = ""
    if cloud:
        # Preview deployments never access the production database.
        is_prod = os.getenv("VERCEL_ENV") == "production"
        database = os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL")
        key_material = os.getenv("BG_SECRET", "")
        admin_password = os.getenv("BG_ADMIN_PASSWORD", "")
        invite = os.getenv("BG_INVITE_CODE", "")
        demo = not (is_prod and database and len(key_material) >= 48
                    and 16 <= len(admin_password) <= 128 and len(invite) >= 12
                    and len({key_material, admin_password, invite}) == 3)
        if not demo:
            from psycopg.conninfo import conninfo_to_dict, make_conninfo
            kwargs = conninfo_to_dict(database)
            if not testing and kwargs.get("sslmode") not in ("verify-ca", "verify-full"):
                kwargs["sslmode"] = "require"
            pg_url = make_conninfo(**kwargs)
        secret = (hashlib.sha512(b"behavioguard/v1/" + key_material.encode()).digest()
                  if not demo else secrets.token_bytes(64))
        hosts = [os.getenv(k, "") for k in ("VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL",
                                             "VERCEL_BRANCH_URL", "BG_HOST")]
        # Vercel handles routing. Use exact host names when system variables are available.
        hosts = [host for host in hosts if host] or [".vercel.app"]
        db_file = None
    else:
        folder = Path(folder or os.environ.get("BG_INSTANCE", ROOT / "instance")).resolve()
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        key = folder / "secret.key"
        if not key.exists():
            with open(os.open(key, os.O_CREAT | os.O_WRONLY | os.O_EXCL, 0o600), "wb") as f:
                f.write(secrets.token_bytes(64))
        secret = key.read_bytes()
        if len(secret) != 64:
            raise RuntimeError("Invalid instance key. Restore the original secret.key.")
        hosts = ["localhost", "127.0.0.1", "[::1]"]
        db_file = str(folder / "behavio.sqlite")
    app.config.update(SECRET_KEY=secret[:32], DATABASE=db_file, PG_URL=pg_url, HOSTED=cloud,
                      TESTING=testing, SESSION_COOKIE_HTTPONLY=True,
                      SESSION_COOKIE_NAME="__Host-bg_session" if cloud else "bg_session",
                      SESSION_COOKIE_SAMESITE="Lax", SESSION_COOKIE_SECURE=cloud or os.environ.get("BG_HTTPS") == "1",
                      MAX_CONTENT_LENGTH=32_768, MAX_FORM_MEMORY_SIZE=32_768,
                      TRUSTED_HOSTS=hosts)
    signing_key = secret[32:]
    placeholder = generate_password_hash(secrets.token_urlsafe())

    @app.teardown_appcontext
    def close_db(_):
        con = g.pop("db", None)
        if con is not None:
            con.close()

    initialized = threading.Event()
    init_lock = threading.Lock()
    if not cloud:
        with app.app_context():
            db().executescript((ROOT / "schema.sql").read_text(encoding="utf-8"))

    @app.before_request
    def request_context():
        g.user = None
        if request.routing_exception is not None or request.endpoint == "static":
            return
        if demo:
            if request.method == "GET" and request.path in ("/", "/practice"):
                return render_template("lab.html", mode="practice", standalone=True)
            return Response("Demo only. Account services are disabled.", status=404)
        if pg_url and not initialized.is_set():
            with init_lock:
                if not initialized.is_set():
                    try:
                        db().bootstrap(generate_password_hash(admin_password, method="scrypt"), now())
                        initialized.set()
                    except Exception:
                        # Avoid logging connection metadata or secrets.
                        return Response("Database unavailable. Check the production connection and schema.", status=503)
        if request.method == "POST":
            token = request.headers.get("X-CSRF-Token") or request.form.get("_csrf", "")
            if not token or not secrets.compare_digest(token.encode(), session.get("csrf", "").encode()):
                abort(400, "The form expired. Reload the page and try again.")
            # Serialize state transitions, including one-time challenges and model changes.
            sql("BEGIN IMMEDIATE")
            sql("DELETE FROM sessions WHERE expires<=?", (now(),))
        if "sid" in session:
            g.user = one("""SELECT u.id,u.username,u.admin,u.protected,u.consent,s.*
                        FROM sessions s JOIN users u ON u.id=s.uid
                        WHERE s.sid=? AND s.expires>?""", (session["sid"], now()))
            if not g.user:
                session.clear()
        session.setdefault("csrf", secrets.token_urlsafe(32))

    @app.after_request
    def prepare(response):
        if "db" in g and db().in_transaction:
            if response.status_code >= 500:
                db().rollback()
            else:
                db().commit()
        response.headers.update({
            "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
            "Permissions-Policy": "microphone=(), camera=(), geolocation=()",
            "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; "
                                       "form-action 'self'; object-src 'none'; style-src 'self'; script-src 'self'"
        })
        return response

    @app.context_processor
    def common():
        unread = 0
        if g.user and g.user["stage"] == "full":
            unread = (one("SELECT count(*) FROM events WHERE alert=1 AND reviewed=0")[0]
                      if g.user["admin"] else one(
                          "SELECT count(*) FROM events WHERE uid=? AND alert=1 AND seen=0",
                          (g.user["id"],))[0])
        return dict(user=g.user, csrf=session.get("csrf"), unread=unread, phrase=ml.PHRASE)

    @app.template_filter("stamp")
    def stamp(timestamp):
        return datetime.fromtimestamp(timestamp, timezone.utc).strftime("%d %b %Y, %H:%M UTC")

    @app.errorhandler(400)
    @app.errorhandler(403)
    @app.errorhandler(404)
    @app.errorhandler(413)
    @app.errorhandler(429)
    def bad(error):
        if request.is_json:
            return jsonify(error=error.description), error.code
        return render_template("notice.html", error=error), error.code

    def auth_limit(username, register=False):
        ip = request.remote_addr or "local"
        keys = ["signup:" + ip] if register else ["login:" + ip, "user:" + username.lower()]
        sql("DELETE FROM throttle WHERE created<?", (now()-600,))
        for k in keys:
            if one("SELECT count(*) FROM throttle WHERE bucket=?", (k,))[0] >= (7 if k.startswith("user:") else 40):
                abort(429, "Too many attempts. Wait ten minutes before trying again.")
        return keys

    @app.route("/register", methods=["GET", "POST"])
    def register():
        if g.user:
            return redirect(url_for("home"))
        if request.method == "POST":
            name = request.form.get("username", "").strip()
            pwd = request.form.get("password", "")
            keys = auth_limit(name, True)
            sql("INSERT INTO throttle VALUES(?,?)", (keys[0], now()))
            if cloud and not secrets.compare_digest(request.form.get("invite", "").encode(), invite.encode()):
                flash("Enter the class invitation code supplied by the administrator.", "error")
            elif not NAME.fullmatch(name) or not 12 <= len(pwd) <= 128 or not pwd.strip():
                flash("Check the username and use a passphrase of 12–128 characters.", "error")
            elif pwd != request.form.get("confirm"):
                flash("The two passwords differ.", "error")
            else:
                added = one("""INSERT INTO users(username,password,created) VALUES(?,?,?)
                               ON CONFLICT DO NOTHING RETURNING id""",
                            (name, generate_password_hash(pwd, method="scrypt"), now()))
                if not added:
                    flash("This username is unavailable. Please choose another.", "error")
                else:
                    uid = added["id"]
                    record(uid, "Account created")
                    begin_session(uid, "full")
                    return redirect(url_for("home"))
        return render_template("auth.html", signup=True)

    @app.route("/login", methods=["GET", "POST"])
    def login():
        if g.user:
            return redirect(url_for("home"))
        if request.method == "POST":
            name = request.form.get("username", "").strip()[:64]
            pwd = request.form.get("password", "")
            keys = auth_limit(name)
            u = one("SELECT * FROM users WHERE lower(username)=lower(?)", (name,))
            valid = check_password_hash(u["password"] if u else placeholder, pwd[:128])
            if not valid or not u or len(pwd) > 128:
                for k in keys:
                    sql("INSERT INTO throttle VALUES(?,?)", (k, now()))
                if u:
                    record(u["id"], "Incorrect password", True)
                flash("The username or password was incorrect.", "error")
                return render_template("auth.html"), 401
            uid = u["id"]
            if u["protected"]:
                if not one("SELECT uid FROM models WHERE uid=? AND version=?", (uid,ml.VERSION)):
                    record(uid, "Sign-in paused. Model unavailable", True)
                    flash("Verification unavailable. Ask the administrator to retrain or reset your profile.", "error")
                    return render_template("auth.html"), 403
                begin_session(uid, "pending")
                record(uid, "Password confirmed · verification pending")
                return redirect(url_for("verify"))
            begin_session(uid, "full")
            record(uid, "Administrator sign-in" if u["admin"] else "Password sign-in · enrolment mode")
            return redirect(url_for("home"))
        return render_template("auth.html")

    @app.post("/logout")
    def logout():
        if g.user:
            sql("DELETE FROM sessions WHERE sid=?", (g.user["sid"],))
        session.clear()
        return redirect(url_for("login"))

    @app.get("/practice")
    def practice():
        return render_template("lab.html", mode="practice")

    @app.get("/")
    @require("any")
    def home():
        u = g.user
        if u["admin"]:
            return redirect(url_for("admin"))
        uid = u["id"]
        last = one("SELECT * FROM events WHERE uid=? AND risk IS NOT NULL ORDER BY id DESC LIMIT 1", (uid,))
        recent = sql("SELECT * FROM events WHERE uid=? ORDER BY id DESC LIMIT 5", (uid,)).fetchall()
        return render_template("home.html", p=progress(uid), last=last, recent=recent)

    @app.route("/enrol", methods=["GET", "POST"])
    @require("student")
    def enrol():
        u = g.user
        if u["protected"]:
            abort(403, "Enrolment is closed for trained accounts.")
        if request.method == "POST":
            if request.form.get("agree") != "yes":
                abort(400, "Consent is required to store samples.")
            sql("UPDATE users SET consent=? WHERE id=?", (now(), u["id"]))
            record(u["id"], "Enrolment consent given")
            return redirect(url_for("enrol"))
        p = progress(u["id"])
        if not u["consent"] or p["current"] >= ml.SAMPLES_PER_ROUND:
            return render_template("enrol.html", p=p)
        return render_template("lab.html", mode="enrol", p=p)

    @app.get("/verify")
    def verify():
        if not g.user or g.user["stage"] != "pending":
            return redirect(url_for("home"))
        return render_template("lab.html", mode="verify")

    def lab_user():
        u = g.user
        if not u or u["admin"]:
            abort(403, "Sign in again to continue.")
        mode = request.json.get("mode") if request.is_json and isinstance(request.json, dict) else ""
        if mode == "enrol" and u["stage"] == "full" and not u["protected"] and u["consent"]:
            if progress(u["id"])["current"] < ml.SAMPLES_PER_ROUND:
                return u
        if mode == "verify" and u["stage"] == "pending" and u["protected"]:
            return u
        abort(403, "This task is unavailable. Reload the page or sign in again.")

    @app.post("/challenge")
    def challenge():
        u = lab_user()
        nonce = secrets.token_urlsafe(32)
        sql("UPDATE sessions SET challenge=?,issued=? WHERE sid=?", (nonce, time.time(), u["sid"]))
        return jsonify(nonce=nonce)

    @app.post("/submit")
    def submit():
        u = lab_user()
        uid = u["id"]
        nonce = request.json.get("nonce")
        if not u["challenge"] or not isinstance(nonce, str) or not hmac.compare_digest(u["challenge"].encode(), nonce.encode()):
            abort(400, "Expired or already used. Restart the test.")
        sql("UPDATE sessions SET challenge=NULL WHERE sid=?", (u["sid"],))
        try:
            sample = ml.clean(request.json.get("features"))
        except ValueError as e:
            abort(400, str(e))
        elapsed = time.time() - u["issued"]
        if elapsed > 300 or elapsed + .25 < (sample["typing_ms"] + sample["mouse_ms"]) / 1000:
            abort(400, "The timing window expired or was inconsistent. Restart the test.")
        if u["stage"] == "full":
            added = one("""INSERT INTO samples(uid,batch,features,created) VALUES(?,?,?,?)
                           ON CONFLICT DO NOTHING RETURNING id""",
                        (uid, u["batch"], json.dumps(sample), now()))
            if not added:
                abort(400, "Duplicate sample. Repeat the test.")
            p = progress(uid)
            if p["current"] == ml.SAMPLES_PER_ROUND:
                record(uid, "Enrolment session completed")
            return jsonify(saved=p["current"], total=p["count"], finished=p["finished"])

        model = one("SELECT * FROM models WHERE uid=?", (uid,))
        try:
            score, familiar, passed = ml.predict(signing_key, uid, model, sample)
        except Exception:
            app.logger.exception("Verification model error")
            record(uid, "Model integrity or runtime failure", True)
            sql("DELETE FROM sessions WHERE uid=?", (uid,))
            session.clear()
            return jsonify(error="Verification unavailable. Contact the administrator."), 503
        uncertain = not passed and (not familiar or score >= 1 - ml.THRESHOLD)
        risk = "Low" if passed else ("Elevated" if uncertain else "High")
        if passed:
            record(uid, "Behaviour verified · Hybrid Transformer-CNN", False, risk)
            begin_session(uid, "full")
            flash("Identity check passed. The Hybrid Transformer-CNN accepted this sample.", "success")
            return jsonify(redirect=url_for("home"))
        record(uid, "Behaviour check declined" + (" · Uncertain" if uncertain else ""), True, risk)
        sql("INSERT INTO throttle VALUES(?,?)", ("user:" + u["username"].lower(), now()))
        attempts = 2 - u["failures"]
        if attempts:
            sql("UPDATE sessions SET failures=failures+1 WHERE sid=?", (u["sid"],))
        else:
            sql("DELETE FROM sessions WHERE sid=?", (u["sid"],))
            session.clear()
        return jsonify(passed=False, remaining=attempts, uncertain=uncertain)

    @app.get("/activity")
    @require("any")
    def activity():
        admin_view = g.user["admin"]
        page = max(1, request.args.get("page", 1, type=int))
        alerts = request.args.get("filter") == "alerts"
        where = "WHERE 1=1" if admin_view else "WHERE e.uid=?"
        params = () if admin_view else (g.user["id"],)
        if alerts:
            where += " AND e.alert=1"
        rows = sql("""SELECT e.*,u.username FROM events e JOIN users u ON e.uid=u.id """
                   + where + " ORDER BY e.id DESC LIMIT 26 OFFSET ?", (*params, (min(page, 1000000)-1)*25)).fetchall()
        return render_template("activity.html", recent=rows[:25], page=page, more=len(rows)>25, alerts=alerts)

    @app.post("/review")
    @require("any")
    def review():
        if g.user["admin"]:
            sql("UPDATE events SET reviewed=1 WHERE alert=1")
        else:
            sql("UPDATE events SET seen=1 WHERE uid=? AND alert=1", (g.user["id"],))
        return redirect(url_for("activity", filter="alerts"))

    @app.get("/admin")
    @require("admin")
    def admin():
        students = []
        for u in sql("SELECT id,username,protected,consent FROM users WHERE admin=0 ORDER BY username"):
            students.append(dict(u) | progress(u["id"]) | {"model": one(
                "SELECT created FROM models WHERE uid=? AND version=?", (u["id"],ml.VERSION))})
        eligible = sum(s["eligible"] for s in students)
        return render_template("admin.html", students=students, eligible=eligible)

    @app.post("/admin/train/<int:uid>")
    @require("admin")
    def fit_model(uid):
        if not one("SELECT id FROM users WHERE admin=0 AND id=?", (uid,)):
            abort(404)
        rows = sql("""SELECT s.uid,s.batch,s.features FROM samples s JOIN users u
                   ON s.uid=u.id WHERE u.consent IS NOT NULL AND u.admin=0 ORDER BY s.id""").fetchall()
        try:
            blob, report, ids = ml.train(rows, uid)
        except ValueError as e:
            flash(str(e), "error")
            return redirect(url_for("admin"))
        sql("DELETE FROM models WHERE uid=?", (uid,))
        sql("INSERT INTO models VALUES (?,?,?,?,?,?)", (uid, now(), ml.VERSION,
            json.dumps(report), blob, ml.sign(signing_key, uid, blob)))
        for participant in ids:
            sql("INSERT INTO contributors VALUES (?,?)", (uid, participant))
        sql("UPDATE users SET protected=1 WHERE id=?", (uid,))
        sql("DELETE FROM sessions WHERE uid=?", (uid,))
        record(uid, "Behavioural verification activated by administrator", True)
        flash("Hybrid Transformer-CNN activated. Sign-ins now require password and behaviour checks.", "success")
        return redirect(url_for("report", uid=uid))

    @app.get("/models/<int:uid>")
    @require("any")
    def report(uid):
        if not g.user["admin"] and g.user["id"] != uid:
            abort(403)
        person = one("SELECT * FROM users WHERE id=? AND admin=0", (uid,))
        if not person:
            abort(404)
        row = one("SELECT created,report FROM models WHERE uid=? AND version=?", (uid,ml.VERSION))
        return render_template("report.html", person=person, row=row, p=progress(uid),
                               r=json.loads(row["report"]) if row else None)

    @app.get("/my-data")
    @require("student")
    def my_data():
        return render_template("data.html", p=progress(g.user["id"]))

    @app.post("/export")
    @require("student")
    def export():
        buf = io.StringIO(newline="")
        writer = csv.writer(buf)
        writer.writerow(["sample", "session", "timestamp_utc", *ml.COLUMNS])
        batches = {}
        uid = g.user["id"]
        for idx, row in enumerate(sql("SELECT * FROM samples WHERE uid=? ORDER BY id", (uid,)), 1):
            values = json.loads(row["features"])
            writer.writerow([idx, batches.setdefault(row["batch"], len(batches)+1),
                             stamp(row["created"]), *[values[k] for k in ml.COLUMNS]])
        record(uid, "Personal sample export")
        return Response(buf.getvalue(), mimetype="text/csv", headers={
            "Content-Disposition": "attachment; filename=behavioguard-samples.csv"})

    @app.post("/withdraw")
    @require("student")
    def withdraw():
        uid = g.user["id"]
        if request.form.get("confirm") != "yes" or not check_password_hash(
                one("SELECT password FROM users WHERE id=?", (uid,))[0], request.form.get("password", "")[:129]):
            flash("Confirm deletion and enter your password.", "error")
            return redirect(url_for("my_data"))
        invalidate(uid)
        sql("UPDATE events SET risk=NULL,forest=NULL,margin=NULL WHERE uid=?", (uid,))
        record(uid, "Behavioural profile deleted", True)
        session.clear()
        flash("Profile deleted. Your account is back in enrolment mode.", "success")
        return redirect(url_for("login"))

    @app.cli.command("create-admin")
    @click.argument("username")
    @click.password_option(confirmation_prompt=True)
    def create_admin(username, password):
        """Create an operator locally, never by public registration."""
        if not NAME.fullmatch(username) or not 12 <= len(password) <= 128 or not password.strip():
            raise click.ClickException("Use a valid username and a 12–128 character passphrase.")
        try:
            sql("INSERT INTO users(username,password,admin,created) VALUES(?,?,1,?)",
                (username, generate_password_hash(password, method="scrypt"), now()))
        except sqlite3.IntegrityError:
            raise click.ClickException("Username is taken.") from None
        click.echo("Administrator created.")

    @app.cli.command("reset-profile")
    @click.argument("username")
    @click.confirmation_option(prompt="Identity checked in person? Remove this user's verifier and require enrolment-mode login?")
    def reset_profile(username):
        """Operator recovery. Preserve consented samples for supervised retraining."""
        sql("BEGIN IMMEDIATE")
        u = one("SELECT id FROM users WHERE lower(username)=lower(?) AND admin=0", (username,))
        if not u:
            raise click.ClickException("No matching participant.")
        uid = u["id"]
        sql("DELETE FROM models WHERE uid=?", (uid,))
        sql("DELETE FROM sessions WHERE uid=?", (uid,))
        sql("DELETE FROM throttle WHERE bucket=?", ("user:" + username.lower(),))
        sql("UPDATE users SET protected=0 WHERE id=?", (uid,))
        record(uid, "Operator reset verification to enrolment mode", True)
        db().commit()
        click.echo("Profile unlocked. Samples retained.")

    return app


# Vercel discovers this WSGI application. Local CLI and tests use the factory.
app = create_app(cloud=True) if os.getenv("VERCEL") == "1" else None

if __name__ == "__main__":
    create_app().run("127.0.0.1", port=5000, debug=False)
