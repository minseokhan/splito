"""Stop 훅 migration-sync.sh 검증 — 가짜 docker로 로컬 DB의 적용 버전을 흉내 낸다."""
import json
import os
import subprocess
from pathlib import Path

import pytest

HOOK = Path(__file__).resolve().parent.parent / ".claude/hooks/migration-sync.sh"


@pytest.fixture
def run(tmp_path):
    repo = tmp_path / "repo"
    migrations = repo / "supabase/migrations"
    migrations.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", str(repo)], check=True)
    for v in ("20260101000000", "20260102000000"):
        (migrations / f"{v}_x.sql").touch()
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()

    def _run(applied, docker_exit=0, active=False):
        docker = bin_dir / "docker"
        docker.write_text(f"#!/bin/bash\nprintf '%s\\n' {' '.join(applied)}\nexit {docker_exit}\n")
        docker.chmod(0o755)
        p = subprocess.run(
            [str(HOOK)],
            input=json.dumps({"cwd": str(repo / "supabase"), "stop_hook_active": active}),
            env={**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}"},
            capture_output=True, text=True, check=True,
        )
        return json.loads(p.stdout)

    return _run


def test_blocks_and_names_only_missing_versions(run):
    out = run(["20260101000000"])
    assert out["decision"] == "block"
    assert "20260102000000" in out["reason"]
    assert "20260101000000" not in out["reason"]


def test_blocks_when_nothing_applied(run):
    assert run([])["decision"] == "block"


def test_passes_when_in_sync(run):
    assert run(["20260101000000", "20260102000000"]) == {}


def test_db_ahead_is_not_blocked(run):
    """로컬 DB는 워크트리들이 공유한다 — 다른 브랜치가 적용한 것은 막지 않는다."""
    assert run(["20260101000000", "20260102000000", "20260103000000"]) == {}


def test_skips_when_db_not_running(run):
    assert run([], docker_exit=1) == {}


def test_does_not_block_twice(run):
    assert run([], active=True) == {}
