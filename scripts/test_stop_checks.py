"""Stop 훅 stop-checks.sh 검증 — 가짜 npm으로 lint/build/test 결과를 흉내 낸다."""
import json
import os
import re
import subprocess
from pathlib import Path

import pytest

HOOK = Path(__file__).resolve().parent.parent / ".claude/hooks/stop-checks.sh"


@pytest.fixture
def run(tmp_path):
    (tmp_path / "package.json").write_text("{}")
    logs = tmp_path / "logs"
    logs.mkdir()

    def _run(fail=None, output="", active=False):
        """fail 단계에서 output을 찍고 실패한다. (훅 결과, 실행된 단계, 남은 로그)를 돌려준다."""
        (tmp_path / "out.txt").write_text(output)
        npm = tmp_path / "npm"
        npm.write_text(
            f'#!/bin/bash\necho "$2" >> "{tmp_path}/calls"\necho "> $2"\n'
            f'[ "$2" = "{fail}" ] && {{ cat "{tmp_path}/out.txt" >&2; exit 1; }}\nexit 0\n'
        )
        npm.chmod(0o755)
        p = subprocess.run(
            [str(HOOK)], cwd=tmp_path, input=json.dumps({"stop_hook_active": active}),
            env={**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}", "TMPDIR": str(logs)},
            capture_output=True, text=True, check=True,
        )
        calls = tmp_path / "calls"
        return json.loads(p.stdout), calls.read_text().split() if calls.exists() else [], list(logs.iterdir())

    return _run


def test_passes_after_all_checks_and_leaves_no_log(run):
    assert run() == ({}, ["lint", "build", "test"], [])


@pytest.mark.parametrize("stage", ["lint", "build", "test"])
def test_any_failing_stage_blocks_with_its_error(run, stage):
    out, calls, _ = run(fail=stage, output="error TS2305: 없는 export")
    assert out["decision"] == "block"
    assert "error TS2305: 없는 export" in out["reason"]
    assert calls[-1] == stage


def test_long_log_is_cut_but_keeps_every_failed_test_and_full_log(run):
    names = [f"  ● 정산 › 실패 {i}" for i in range(5)]
    body = "\n".join(["FAIL src/a.test.ts", *names, "  ● Console", *names, *["at stack"] * 500, "Tests: 5 failed"])
    out, _, logs = run(fail="test", output=body)
    reason = out["reason"]
    assert len(reason.splitlines()) < 80
    assert all(n.strip() in reason for n in names)
    assert "● Console" not in reason
    assert "실패 목록(6건" in reason  # FAIL 1 + 테스트 5, 중복 제거
    assert "FAIL src/a.test.ts" in reason and "Tests: 5 failed" in reason
    assert str(logs[0]) in reason and body in logs[0].read_text()
    assert re.search(r"전체 \d+줄", reason)


def test_mass_failure_caps_names_and_reports_total(run):
    body = "\n".join([f"  ● 실패 {i}" for i in range(300)] + ["at stack"] * 100)
    reason = run(fail="test", output=body)[0]["reason"]
    assert "300건" in reason
    assert reason.count("● 실패") == 50


def test_does_not_block_twice(run):
    assert run(fail="lint", active=True)[:2] == ({}, [])
