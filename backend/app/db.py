from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from .config import settings


def database_path() -> Path:
    path = Path(settings.database_path)
    if not path.is_absolute():
        path = Path(__file__).resolve().parents[1] / path
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    connection = sqlite3.connect(database_path())
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def _upgrade_roles(db):
    # Both tables reference each other. Rebuild inside one transaction and
    # recheck all foreign keys before committing. Keep existing ids and sequences.
    db.execute("PRAGMA foreign_keys=OFF")
    try:
        db.execute("BEGIN IMMEDIATE")
        for table in ("users", "invite_codes"):
            ddl = db.execute("SELECT sql FROM sqlite_master WHERE name=?", (table,)).fetchone()[0]
            if "'alumni'" in ddl:
                continue
            marker = "'admin'" if table == "users" else "'teacher'"
            if ddl.count(marker) != 1:
                raise RuntimeError("Unrecognized role schema")
            seq = db.execute("SELECT seq FROM sqlite_sequence WHERE name=?", (table,)).fetchone()
            db.execute(ddl.replace(table, table + "_upgrade", 1).replace(marker, marker + ", 'alumni'"))
            db.execute(f"INSERT INTO {table}_upgrade SELECT * FROM {table}")
            db.execute(f"DROP TABLE {table}")
            db.execute(f"ALTER TABLE {table}_upgrade RENAME TO {table}")
            if seq:
                db.execute("UPDATE sqlite_sequence SET seq=max(seq,?) WHERE name=?", (seq[0],table))
        db.execute("CREATE INDEX IF NOT EXISTS idx_invites_status ON invite_codes(status)")
        if db.execute("PRAGMA foreign_key_check").fetchone():
            raise RuntimeError("Inconsistent account references")
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.execute("PRAGMA foreign_keys=ON")


def init_db() -> None:
    with get_db() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'admin', 'alumni')),
                display_name TEXT NOT NULL,
                invite_code_id INTEGER,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                last_login_at TEXT,
                FOREIGN KEY (invite_code_id) REFERENCES invite_codes(id)
            );
            CREATE TABLE IF NOT EXISTS invite_codes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                code_hash TEXT NOT NULL UNIQUE,
                code_hint TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'alumni')),
                status TEXT NOT NULL DEFAULT 'unused' CHECK (status IN ('unused', 'used', 'disabled')),
                expires_at TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                used_at TEXT,
                used_by INTEGER,
                created_by INTEGER,
                FOREIGN KEY (used_by) REFERENCES users(id),
                FOREIGN KEY (created_by) REFERENCES users(id)
            );
            CREATE TABLE IF NOT EXISTS jobs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                company TEXT NOT NULL DEFAULT '',
                description TEXT NOT NULL,
                location TEXT NOT NULL DEFAULT '',
                source_url TEXT NOT NULL DEFAULT '',
                source_name TEXT NOT NULL DEFAULT '',
                source_date TEXT NOT NULL DEFAULT '',
                data_kind TEXT NOT NULL DEFAULT 'user',
                analysis_json TEXT NOT NULL DEFAULT '{}',
                created_by INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (created_by) REFERENCES users(id)
            );
            CREATE TABLE IF NOT EXISTS student_profiles (
                user_id INTEGER PRIMARY KEY,
                major TEXT NOT NULL DEFAULT '',
                grade TEXT NOT NULL DEFAULT '',
                phone TEXT NOT NULL DEFAULT '',
                email TEXT NOT NULL DEFAULT '',
                skills_json TEXT NOT NULL DEFAULT '[]',
                projects_json TEXT NOT NULL DEFAULT '[]',
                availability_json TEXT NOT NULL DEFAULT '{}',
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS resumes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                student_id INTEGER NOT NULL,
                job_id INTEGER,
                title TEXT NOT NULL,
                content_json TEXT NOT NULL DEFAULT '{}',
                is_shared INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL
            );
            CREATE TABLE IF NOT EXISTS interviews (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                student_id INTEGER NOT NULL,
                job_id INTEGER,
                resume_id INTEGER,
                status TEXT NOT NULL DEFAULT 'active',
                messages_json TEXT NOT NULL DEFAULT '[]',
                report_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL,
                FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE SET NULL
            );
            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_by INTEGER,
                FOREIGN KEY (updated_by) REFERENCES users(id)
            );
            CREATE TABLE IF NOT EXISTS activity_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                action TEXT NOT NULL,
                details_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
            );
            CREATE INDEX IF NOT EXISTS idx_invites_status ON invite_codes(status);
            CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_logs_created_at ON activity_logs(created_at DESC);
        """)
        _upgrade_roles(db)
        db.execute("BEGIN IMMEDIATE")
        if "extra_json" not in {r["name"] for r in db.execute("PRAGMA table_info(student_profiles)")}:
            db.execute("ALTER TABLE student_profiles ADD COLUMN extra_json TEXT NOT NULL DEFAULT '{}'")
        db.execute("""CREATE TABLE IF NOT EXISTS growth(
            student_id INTEGER PRIMARY KEY REFERENCES users(id), state_json TEXT NOT NULL)""")
        db.execute("""CREATE TABLE IF NOT EXISTS nominations(
            id INTEGER PRIMARY KEY, teacher_id INTEGER NOT NULL REFERENCES users(id),
            student_id INTEGER NOT NULL REFERENCES users(id), job_id INTEGER NOT NULL REFERENCES jobs(id),
            status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(teacher_id,student_id,job_id))""")
        db.execute("""CREATE TABLE IF NOT EXISTS turn_requests(
            interview_id INTEGER REFERENCES interviews(id), request_id TEXT, version INTEGER NOT NULL,
            PRIMARY KEY(interview_id,request_id))""")
        db.execute("UPDATE jobs SET data_kind='demo_template' WHERE id=1 AND company='示例企业' AND title='计算机视觉算法实习生' AND data_kind='user'")
        resume_columns = {row["name"] for row in db.execute("PRAGMA table_info(resumes)")}
        if "version" not in resume_columns:
            db.execute("ALTER TABLE resumes ADD COLUMN version INTEGER NOT NULL DEFAULT 1")
        interview_columns = {row["name"] for row in db.execute("PRAGMA table_info(interviews)")}
        if "context_json" not in interview_columns:
            db.execute("ALTER TABLE interviews ADD COLUMN context_json TEXT NOT NULL DEFAULT '{}'")
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS resume_shares (
                resume_id INTEGER NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
                teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
                resume_version INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (resume_id, teacher_id, job_id)
            )
            """
        )
        db.execute("CREATE INDEX IF NOT EXISTS idx_resume_shares_teacher_job ON resume_shares(teacher_id, job_id)")
        job_columns = {row["name"] for row in db.execute("PRAGMA table_info(jobs)")}
        for column, definition in (
            ("source_name", "TEXT NOT NULL DEFAULT ''"),
            ("source_date", "TEXT NOT NULL DEFAULT ''"),
            ("data_kind", "TEXT NOT NULL DEFAULT 'user'"),
        ):
            if column not in job_columns:
                db.execute(f"ALTER TABLE jobs ADD COLUMN {column} {definition}")
        for column,kind in (("archived","INTEGER NOT NULL DEFAULT 0"),("salary","TEXT NOT NULL DEFAULT ''"),
                            ("deadline","TEXT NOT NULL DEFAULT ''"),("revision","INTEGER NOT NULL DEFAULT 1"),
                            ("verification_status","TEXT NOT NULL DEFAULT 'unverified'"),
                            ("verified_at","TEXT NOT NULL DEFAULT ''"),
                            ("source_closed","INTEGER NOT NULL DEFAULT 0")):
            if column not in job_columns:
                db.execute(f"ALTER TABLE jobs ADD COLUMN {column} {kind}")
        db.execute("""CREATE TABLE IF NOT EXISTS bookmarks(
            student INTEGER REFERENCES users(id), job INTEGER REFERENCES jobs(id), PRIMARY KEY(student,job))""")
        db.execute("""CREATE TABLE IF NOT EXISTS targets(
            student INTEGER PRIMARY KEY REFERENCES users(id), job INTEGER REFERENCES jobs(id))""")
        db.execute("""CREATE TABLE IF NOT EXISTS stages(
            id INTEGER PRIMARY KEY, student INTEGER NOT NULL REFERENCES users(id), job INTEGER NOT NULL REFERENCES jobs(id),
            stage INTEGER NOT NULL, plan TEXT NOT NULL, proof TEXT NOT NULL DEFAULT '[]',
            updated TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(student,job,stage))""")
        db.execute("""CREATE TABLE IF NOT EXISTS stories(
            author INTEGER PRIMARY KEY REFERENCES users(id), direction TEXT, destination TEXT,
            journey TEXT, advice TEXT, updated TEXT DEFAULT CURRENT_TIMESTAMP)""")
        db.execute("""CREATE TABLE IF NOT EXISTS classes(
            id INTEGER PRIMARY KEY, owner INTEGER REFERENCES users(id), name TEXT NOT NULL, code TEXT NOT NULL UNIQUE)""")
        db.execute("""CREATE TABLE IF NOT EXISTS members(
            class_id INTEGER REFERENCES classes(id), student INTEGER REFERENCES users(id),
            note TEXT DEFAULT '', PRIMARY KEY(class_id,student))""")
        member_columns = {row["name"] for row in db.execute("PRAGMA table_info(members)")}
        if "profile_shared" not in member_columns:
            db.execute("ALTER TABLE members ADD COLUMN profile_shared INTEGER NOT NULL DEFAULT 0")
        if "project_summary" not in member_columns:
            db.execute("ALTER TABLE members ADD COLUMN project_summary TEXT NOT NULL DEFAULT ''")
        if "learning_skills" not in member_columns:
            db.execute("ALTER TABLE members ADD COLUMN learning_skills TEXT NOT NULL DEFAULT '[]'")
        db.execute("""CREATE TABLE IF NOT EXISTS assessments(
            id INTEGER PRIMARY KEY, student INTEGER REFERENCES users(id), topic TEXT, score INTEGER, total INTEGER,
            updated TEXT DEFAULT CURRENT_TIMESTAMP,
            paper TEXT NOT NULL DEFAULT 'foundation')""")
        if "paper" not in {r["name"] for r in db.execute("PRAGMA table_info(assessments)")}:
            db.execute("ALTER TABLE assessments ADD COLUMN paper TEXT NOT NULL DEFAULT 'foundation'")
        db.execute("""CREATE TABLE IF NOT EXISTS resume_history(
            resume INTEGER REFERENCES resumes(id), version INTEGER, title TEXT, content TEXT,
            saved TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(resume,version))""")
        db.execute("""CREATE TABLE IF NOT EXISTS job_feed_cache(
            source TEXT PRIMARY KEY,
            jobs_json TEXT NOT NULL DEFAULT '[]',
            last_success_at INTEGER,
            last_checked_at INTEGER,
            next_retry_at INTEGER,
            attempt_id TEXT,
            status TEXT NOT NULL DEFAULT 'never')""")
        db.execute("""CREATE TABLE IF NOT EXISTS job_feed_imports(
            source TEXT NOT NULL REFERENCES job_feed_cache(source),
            external_id INTEGER NOT NULL,
            job_id INTEGER NOT NULL UNIQUE REFERENCES jobs(id),
            content_hash TEXT NOT NULL,
            last_seen_at INTEGER NOT NULL,
            PRIMARY KEY(source,external_id))""")
