"""Request-scoped PostgreSQL connections for a small, supervised classroom.
Only statements defined by the application pass through this adapter.
"""
from pathlib import Path

import psycopg
from psycopg.pq import TransactionStatus
from psycopg.rows import dict_row


class Record(dict):
    """Match the column-name and positional lookups used by sqlite3.Row."""
    def __getitem__(self, key):
        return tuple(self.values())[key] if isinstance(key, int) else super().__getitem__(key)


def record_factory(cursor):
    build = dict_row(cursor)
    return lambda fields: Record(build(fields))


class Connection:
    def __init__(self, url):
        self.raw = psycopg.connect(url, connect_timeout=8, autocommit=True, prepare_threshold=None,
                                   row_factory=record_factory)

    @property
    def in_transaction(self):
        return self.raw.info.transaction_status in (TransactionStatus.INTRANS, TransactionStatus.INERROR)

    def execute(self, statement, params=()):
        if statement == "BEGIN IMMEDIATE":
            self.raw.execute("BEGIN")
            # Serialize mutations across serverless instances for this small lab.
            self.raw.execute("SET LOCAL lock_timeout='12s'")
            return self.raw.execute("SELECT pg_advisory_xact_lock(820617419)")
        return self.raw.execute(statement.replace("?", "%s"), params)

    def bootstrap(self, admin_hash, timestamp):
        self.execute("BEGIN IMMEDIATE")
        try:
            schema = Path(__file__).with_name("postgres.sql").read_text(encoding="utf-8")
            for ddl in schema.split(";"):
                if ddl.strip():
                    self.execute(ddl)
            self.execute("""INSERT INTO users(username,password,admin,created)
                         VALUES ('labadmin',?,1,?) ON CONFLICT DO NOTHING""", (admin_hash, timestamp))
            self.commit()
        except Exception:
            self.rollback()
            raise

    def close(self):
        self.raw.close()

    def commit(self):
        self.raw.commit()

    def rollback(self):
        self.raw.rollback()
