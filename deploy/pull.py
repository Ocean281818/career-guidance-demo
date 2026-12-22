#!/usr/bin/env python3
"""Update the local stack from a successful push to this public repository."""
import argparse
import fcntl
import json
import os
import re
import signal
import sqlite3
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path("/opt/career-guidance-demo")
REPO = "Ocean281818/career-guidance-demo"
REMOTE = f"https://github.com/{REPO}.git"
RUNS = (f"https://api.github.com/repos/{REPO}/actions/workflows/deploy.yml/runs"
        "?branch=main&event=push&per_page=1")
SHA = re.compile(r"[0-9a-f]{40}")


def candidate():
    with urlopen(Request(RUNS, headers={"Accept": "application/vnd.github+json"}), timeout=20) as response:
        rows = json.load(response)["workflow_runs"]
    if not rows:
        return None
    run = rows[0]
    if (run["event"] == "push" and run["head_branch"] == "main"
            and run["path"] == ".github/workflows/deploy.yml"
            and run["head_repository"]["full_name"] == REPO
            and run["status"] == "completed" and run["conclusion"] == "success"
            and SHA.fullmatch(run["head_sha"])):
        return run["head_sha"], run["id"]
    return None


def run(*args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def checkout(sha):
    releases = ROOT / "releases"
    releases.mkdir(exist_ok=True)
    folder = releases / sha
    if not folder.exists():
        with tempfile.TemporaryDirectory(dir=releases) as tmp:
            run("git", "clone", "--quiet", "--single-branch", "--depth=1", "--branch=main",
                REMOTE, tmp, timeout=120)
            if subprocess.check_output(["git", "-C", tmp, "rev-parse", "HEAD"]).decode().strip() != sha:
                raise RuntimeError("main changed during checkout. Wait for the next check.")
            Path(tmp).rename(folder)
    head = subprocess.check_output(["git", "-C", folder, "rev-parse", "HEAD"]).decode().strip()
    dirty = subprocess.check_output(["git", "-C", folder, "status", "--porcelain", "--ignored"])
    if head != sha or dirty:
        raise RuntimeError("Deployment checkout does not match the tested commit")
    return folder


def compose(folder, *args):
    env = dict(os.environ, CAREER_ENV_FILE=str(ROOT / ".env"), CAREER_REVISION=folder.name)
    run("docker", "compose", "--env-file", "/dev/null", "-p", "career-demo",
        "-f", "docker-compose.yml", "-f", "deploy/compose.caddy.yml",
        *args, cwd=folder, env=env)


def backup(previous):
    # SQLite's backup API copies a consistent snapshot even while WAL writes continue.
    mount = subprocess.check_output([
        "docker", "volume", "inspect", "career-demo_career-data", "--format", "{{.Mountpoint}}"
    ], text=True).strip()
    source = Path(mount) / "career_demo.sqlite3"
    if not source.is_file():
        raise RuntimeError("Database is missing. Refusing to start with empty user data.")
    backups = ROOT / "backups"
    backups.mkdir(exist_ok=True)
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    dest = backups / f"{timestamp}-{previous.name[:12]}.sqlite3"
    tmp = dest.with_suffix(".tmp")
    try:
        db = sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)
        try:
            copy = sqlite3.connect(tmp)
            try:
                db.backup(copy)
                if copy.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                    raise RuntimeError("SQLite backup did not pass quick_check")
            finally:
                copy.close()
        finally:
            db.close()
        tmp.replace(dest)
    finally:
        tmp.unlink(missing_ok=True)
    return dest.name


def activate(folder):
    compose(folder, "up", "-d", "--no-build", "--pull", "never", "--wait", "--wait-timeout", "90")
    with urlopen("http://127.0.0.1:18765/api/health", timeout=10) as response:
        health = json.load(response)
    if health.get("ok") is not True or health.get("service") != "career-demo":
        raise RuntimeError("Unexpected API health response")
    with urlopen("http://127.0.0.1:18765/", timeout=10) as response:
        if b'id="root"' not in response.read():
            raise RuntimeError("Frontend entry point is missing")


def record(result, **details):
    details.update(result=result, updated_at=datetime.now(timezone.utc).isoformat())
    tmp = ROOT / ".status.tmp"
    tmp.write_text(json.dumps(details, indent=2) + "\n")
    tmp.replace(ROOT / "status.json")
    print(f"{result}: {details['commit']}", flush=True)


def deploy(retry=False):
    current = ROOT / "current"
    previous = current.resolve(strict=True) if current.is_symlink() else None
    if previous and (previous.parent != ROOT / "releases" or not SHA.fullmatch(previous.name)):
        raise RuntimeError("Unexpected current release path")
    status = ROOT / "status.json"
    last = json.loads(status.read_text()) if status.exists() else {}
    if last.get("result") == "switching" and (not previous or previous.name != last["commit"]):
        # A killed process may have replaced just one of the two containers.
        if previous:
            activate(previous)
        else:
            compose(ROOT / "releases" / last["commit"], "down")
        record("interrupted", commit=last["commit"], active=previous.name if previous else None)
        return
    target = candidate()
    if not target:
        return
    sha, run_id = target
    if previous and previous.name == sha:
        if last.get("result") == "switching":
            record("deployed", commit=sha, run_id=run_id, active=sha)
        return
    if not retry and last.get("commit") == sha and last["result"] in ("rolled_back", "interrupted", "failed"):
        return
    details = dict(commit=sha, run_id=run_id, active=previous.name if previous else None)
    folder = checkout(sha)
    compose(folder, "config", "--quiet")
    compose(folder, "build")
    # main can advance while the Docker build runs.
    remote_head = subprocess.check_output(
        ["git", "ls-remote", "--exit-code", REMOTE, "refs/heads/main"], text=True, timeout=30
    ).split()[0]
    if remote_head != sha:
        return
    if previous:
        details["backup"] = backup(previous)
    record("switching", **details)
    try:
        activate(folder)
        next_link = ROOT / ".next"
        next_link.unlink(missing_ok=True)
        next_link.symlink_to(folder)
        next_link.replace(current)
    except BaseException:
        # Never replace the live DB with the snapshot. Registrations can arrive mid-update.
        if previous:
            activate(previous)
            record("rolled_back", **details)
        else:
            compose(folder, "down")
            record("failed", **details)
        raise
    details.update(previous=details["active"], active=sha)
    record("deployed", **details)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--retry", action="store_true", help="retry a previously rolled-back main commit")
    args = parser.parse_args()
    os.umask(0o077)
    os.environ["GIT_TERMINAL_PROMPT"] = "0"
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    with (ROOT / "deploy.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        if not os.environ.get("CADDY_NETWORK") or (ROOT / ".env").stat().st_mode & 0o077:
            raise RuntimeError("Set CADDY_NETWORK and restrict the private .env to its owner")
        deploy(args.retry)


if __name__ == "__main__":
    main()
