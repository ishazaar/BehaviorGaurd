"""A small interactive launcher for the local classroom app."""
import threading
import webbrowser

import click
from werkzeug.serving import make_server

from app import create_app, one


def main():
    application = create_app()
    with application.app_context():
        if not one("SELECT 1 FROM users WHERE admin=1"):
            print("First launch. Create an administrator before participants register.")
            print("Choose 3–30 letters, digits or underscores. Begin with a letter.")
            print("Use a 12–128 character passphrase. Input is hidden while you type.")
            while True:
                name = click.prompt("Administrator username", default="labadmin").strip()
                try:
                    application.cli.main(args=["create-admin", name], standalone_mode=False)
                    break
                except click.ClickException as exc:
                    click.echo(exc.format_message())
    server = make_server("127.0.0.1", 5000, application, threaded=True)
    url = "http://127.0.0.1:5000/"
    print(f"Open {url} in your browser. Keep this window open. Stop with Ctrl+C.")
    threading.Timer(0.5, webbrowser.open, args=(url,)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Server stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
