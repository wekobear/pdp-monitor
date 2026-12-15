"""Publish new PDP runs from a clone and verify the selected run on GitHub Pages."""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path


HISTORY = "docs/assets/history.js"
RUN_ID = r"[0-9]{4}-[0-9]{2}-[0-9]{2}(?:-(?:[01][0-9]|2[0-3])[0-5][0-9][0-5][0-9])?"
RECORD = re.compile(r"docs/data/(" + RUN_ID + r")/(snapshot\.json|log\.csv)")
IMAGE = re.compile(r"docs/evidence/([a-f0-9]{64})\.webp")
ENV = dict(os.environ, GH_HOST="github.com", GH_PROMPT_DISABLED="1",
           GIT_TERMINAL_PROMPT="0", GIT_NO_REPLACE_OBJECTS="1")


class Stop(Exception):
    """Only fixed, non-sensitive diagnostics are printed."""


def require(ok, message):
    if not ok:
        raise Stop(message)


def run(*args, timeout=60, error="Git 操作失败，请检查仓库、权限或远端分支"):
    try:
        result = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, env=ENV, timeout=timeout, check=True)
    except (OSError, subprocess.SubprocessError):
        raise Stop(error) from None
    return result.stdout.decode("utf-8").rstrip("\n")


def git(*args, **kwargs):
    return run("git", *args, **kwargs)


def api(repo, endpoint, timeout=30):
    return json.loads(run("gh", "api", "--hostname", "github.com", "repos/" + repo + endpoint,
                          timeout=timeout, error="无法读取 GitHub 仓库或 Pages，请检查 gh 登录与访问权限"))


def check_origin(repo):
    require(git("symbolic-ref", "--short", "HEAD") == "main", "请在 main 分支运行")
    allowed = {prefix + repo.lower() + suffix
               for prefix in ("https://github.com/", "git@github.com:", "ssh://git@github.com/")
               for suffix in ("", ".git")}
    for flags in ([], ["--push"]):
        url = git("remote", "get-url", "--all", *flags, "origin")
        require(url.lower() in allowed, "origin 的读取或推送地址与 --repo 不一致，请检查克隆来源")


def pages_url(repo, info):
    source = info.get("source") or {}
    require(source.get("branch") == "main" and source.get("path") == "/docs",
            "请先将仓库的 Pages 来源设为 main 分支的 /docs")
    owner, name = repo.split("/")
    host = owner.lower() + ".github.io"
    expected = "https://" + host + ("/" if name.lower() == host else "/" + name.lower() + "/")
    url = (info.get("html_url") or "").rstrip("/") + "/"
    require(info.get("public") is not False and url.lower() == expected,
            "仅支持目标仓库已公开的 HTTPS github.io 地址")
    return url


def changes():
    rows = git("status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames")
    paths = []
    for row in rows.split("\0"):
        if not row:
            continue
        state, path = row[:2], row[3:]
        record = RECORD.fullmatch(path)
        allowed = (state in {" M", "M ", "MM"} if path == HISTORY else
                   state in {"??", "A ", "AM", " A"} and
                   ((record and len(record[1]) > 10) or IMAGE.fullmatch(path)))
        require(allowed, "存在非轮次增量、删除或旧记录修改，请先单独处理")
        file = Path.cwd() / path
        require(file.is_file() and file.resolve() == file, "增量只允许普通文件")
        paths.append(path)
    return paths


def audit(raw):
    """Check every tree transition, including intermediate commits later reverted."""
    fields = raw.rstrip("\0").split("\0")
    require(len(fields) % 2 == 0, "无法核对 Git 文件清单")
    paths = set()
    runs = {}
    for info, path in zip(fields[::2], fields[1::2]):
        before, after, _, _, status = info.split()
        data = RECORD.fullmatch(path)
        valid = (path == HISTORY and status == "M" and before == ":100644" or
                 (data or IMAGE.fullmatch(path)) and status == "A" and before == ":000000")
        require(valid and after == "100644", "待推送记录含非白名单路径、非普通文件或历史覆盖")
        if data:
            key = data[1]
            date.fromisoformat(key[:10])
            require(len(key) > 10, "新增轮次目录须包含北京时间时分秒")
            runs.setdefault(key, set()).add(data[2])
        paths.add(path)
    require(HISTORY in paths and runs and all(len(files) == 2 for files in runs.values()),
            "每个新增轮次须同时包含历史索引、该轮 snapshot.json 和 log.csv")
    return paths, sorted(runs)


def check_pending(remote, head):
    if remote == head:
        return
    git("merge-base", "--is-ancestor", remote, head, error="本地未包含远端 main 的最新提交，请先同步")
    parent = remote
    for row in git("rev-list", "--reverse", "--parents", remote + ".." + head).splitlines():
        commit, *parents = row.split()
        require(parents == [parent], "增量推送不接受合并或非线性历史")
        audit(git("diff", "--raw", "-z", "--no-renames", parent, commit, "--"))
        parent = commit
    require(parent == head, "本地提交链不完整")


def prepare(remote, verify_only):
    head = git("rev-parse", "HEAD")
    paths = changes()
    if verify_only:
        require(not paths and remote == head, "仅验证要求工作区干净，且当前提交已在远端 main")
        return head
    check_pending(remote, head)
    if paths:
        git("add", "--", *paths)
        staged, runs = audit(git("diff", "--cached", "--raw", "-z", "--no-renames", "HEAD", "--"))
        require(staged == set(paths), "暂存文件与已检查的清单不一致，请复查后重试")
        period = runs[0] if len(runs) == 1 else runs[0] + ".." + runs[-1]
        git("commit", "-m", "data: add US PDP monitoring records for " + period,
            error="提交失败，请检查 Git 作者设置与提交钩子，修正后重试")
        head = git("rev-parse", "HEAD")
        check_pending(remote, head)
    return head


def evidence(run_id=None):
    snapshots = sorted(Path("docs/data").glob("*/snapshot.json"),
                       key=lambda p: p.parent.name, reverse=True)
    require(snapshots and all(RECORD.fullmatch(p.as_posix()) for p in snapshots), "找不到有效轮次快照")
    if run_id is not None:
        snapshots = [p for p in snapshots if p.parent.name <= run_id]
        require(snapshots and snapshots[0].parent.name == run_id, "找不到指定轮次的快照")
    selected = snapshots[0]
    key = selected.parent.name
    row = json.loads(selected.read_bytes())
    require(row["date"] == key[:10] and row.get("runId", row["date"]) == key and
            row["folder"] == "data/" + key, "快照与指定轮次不匹配")
    files = {p.relative_to("docs").as_posix(): p.read_bytes()
             for p in [Path("docs/index.html"), Path(HISTORY), selected, selected.with_name("log.csv")]}
    image = None
    for path in snapshots:
        match = re.search(r'"(evidence/([0-9a-f]{64})\.webp)"', path.read_text(encoding="utf-8"))
        if match:
            image = (match[1], match[2])
            require(hashlib.sha256((Path("docs") / match[1]).read_bytes()).hexdigest() == match[2],
                    "本地证据图片与文件名哈希不一致")
            if path != selected:
                print("本轮无图，改验此前最近一轮有图的证据。")
            break
    return files, image


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def verify(repo, head, base, files, image, timeout):
    # Never forward GitHub credentials or follow redirects to another site.
    opener = urllib.request.build_opener(NoRedirect())
    deadline = time.monotonic() + timeout

    def remaining():
        return max(.1, min(20, deadline - time.monotonic()))

    def download(path, maximum):
        request = urllib.request.Request(base + path + "?check=" + head + "-" + str(time.time_ns()),
                                         headers={"Cache-Control": "no-cache"})
        with opener.open(request, timeout=remaining()) as response:
            require(response.status == 200, "线上文件暂不可用")
            return response.read(maximum + 1)

    while True:
        try:
            require(api(repo, "/commits/main", remaining())["sha"] == head, "远端 main 提交不一致")
            info = api(repo, "/pages", remaining())
            require(pages_url(repo, info) == base and info.get("status") == "built", "Pages 尚未完成构建")
            for path, data in files.items():
                require(download(path, len(data)) == data, "线上页面、历史索引、轮次快照或日志与本地不一致")
            if image:
                path, sha = image
                content = download(path, (Path("docs") / path).stat().st_size)
                require(hashlib.sha256(content).hexdigest() == sha, "线上证据图片哈希不一致")
            key = next(Path(path).parent.name for path in files if path.endswith("/snapshot.json"))
            print("核验通过", head, base, "轮次", key, "含证据图片 SHA-256" if image else "仅核验页面和数据")
            return
        except Stop as exc:
            reason = str(exc)
        except (OSError, ValueError, KeyError):
            reason = "GitHub 或 Pages 响应暂不可用"
        left = deadline - time.monotonic()
        require(left > 0, reason + "。验证超时，可用 --verify-only 重试")
        time.sleep(min(8, left))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", required=True, metavar="OWNER/NAME")
    parser.add_argument("--verify-only", action="store_true")
    parser.add_argument("--run-id", help="核验指定轮次，默认最新一轮。历史轮次仅可配合 --verify-only")
    parser.add_argument("--timeout", type=int, default=240, help="Pages 核验等待秒数")
    args = parser.parse_args()
    repo = args.repo
    require(args.run_id is None or re.fullmatch(RUN_ID, args.run_id), "轮次编号格式不正确")
    require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_.-]+", repo)
            and repo.split("/")[1] not in {".", ".."} and args.timeout > 0,
            "请填写 --repo owner/name 与正整数超时秒数")
    root = Path.cwd()
    require(root == Path(__file__).resolve().parents[1] == Path(git("rev-parse", "--show-toplevel")).resolve(),
            "请从项目克隆根目录执行")
    check_origin(repo)
    run(sys.executable, "-B", "tools/monitor.py", "check", timeout=180,
        error="本地检查失败，请运行 python3 -B tools/monitor.py check 并修复")
    view = json.loads(run("gh", "repo", "view", repo, "--json", "nameWithOwner,url",
                          error="无法读取目标仓库，请检查 gh 登录和 --repo"))
    require(view["nameWithOwner"].lower() == repo.lower() and
            view["url"].lower() == "https://github.com/" + repo.lower(), "GitHub 仓库身份不一致")
    base = pages_url(repo, api(repo, "/pages"))
    remote = api(repo, "/commits/main")["sha"]
    require(re.fullmatch("[a-f0-9]{40}", remote), "远端 main 提交无效")
    if args.run_id and not args.verify_only:
        latest = max((p.parent.name for p in Path("docs/data").glob("*/snapshot.json")), default=None)
        require(args.run_id == latest, "仅可发布最新轮次，历史轮次请使用 --verify-only")
    head = prepare(remote, args.verify_only)
    files, image = evidence(args.run_id)
    check_origin(repo)
    require(not changes() and git("rev-parse", "HEAD") == head, "工作区或提交已变化，请重新检查")
    if not args.verify_only and remote != head:
        git("-c", "remote.origin.mirror=false", "push", "--no-follow-tags", "origin", head + ":refs/heads/main",
            timeout=180, error="推送未确认，请检查网络、分支与权限后重跑同一命令")
    verify(repo, head, base, files, image, args.timeout)


if __name__ == "__main__":
    try:
        main()
    except Stop as exc:
        sys.exit(str(exc))
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        sys.exit("无法核验文件或服务响应，请检查本地数据和远端配置")
