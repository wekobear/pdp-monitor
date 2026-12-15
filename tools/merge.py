#!/usr/bin/env python3
"""合并一个私有轮次目录内的独立采集结果，不更新基线或公开数据。"""

import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
from datetime import datetime
from pathlib import Path


REPO = Path(__file__).resolve().parents[1]
MANIFEST = "采集清单.json"
VIEWS = ([390, 844], [1440, 900])
REQUIRED = ("首屏", "价格", "促销", "全页", "交互前", "交互后")
ERRORS = (ValueError, OSError, TypeError, RecursionError)


def folder(root, *names, create=False):
    # 只接收固定目录名或已校验的标识。逐级检查，避免借助链接写到轮次外。
    for name in names:
        root = root / name
        if root.is_symlink():
            raise ValueError("不接受目录符号链接")
        if create:
            root.mkdir(mode=0o700, exist_ok=True)
        if not root.is_dir():
            raise ValueError("目录不存在")
    return root


def read(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError("文件缺失或并非常规文件")
    return path.read_bytes()


def store(path, data, replace=False):
    """先完整写入临时文件，再以不覆盖已有文件的方式安装证据。"""
    if not replace and path.exists():
        if read(path) != data:
            raise ValueError("同名文件内容不同，保留原件，请换名补拍并更新子清单")
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        tmp = Path(out.name)
        try:
            out.write(data)
            out.flush()
            if replace:
                os.replace(tmp, path)
            else:
                os.link(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)


def copy_evidence(job, root, product, view, file, shot=None):
    prefix = ("证据", product, view)
    suffix = ".png" if shot is not None else ".txt"
    if not isinstance(file, str) or "\\" in file or any(ord(c) < 32 for c in file):
        raise ValueError("文件名无效")
    parts = file.split("/")
    if len(parts) != 4 or tuple(parts[:3]) != prefix or not parts[3].endswith(suffix):
        raise ValueError("路径须匹配本商品、视口和文件类型")
    name = parts[3]
    data = read(folder(job, *prefix) / name)
    if shot is not None:
        if not data.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError("截图不是 PNG")
        digest = hashlib.sha256(data).hexdigest()
        if shot.get("bytes", len(data)) != len(data) or shot.get("sha256", digest) != digest:
            raise ValueError("截图字节数或 SHA-256 与子清单不符")
        shot.update(bytes=len(data), sha256=digest)
    store(folder(root, *prefix, create=True) / name, data)


def merge_row(job, root, product, row, problems):
    pid = product["id"]
    view = "x".join(map(str, row["viewport"]))
    expected = row.get("expected", {})
    if not isinstance(expected, dict) or any(
        k in expected and k in product and expected[k] != product[k]
        for k in ("id", "url", "sku", "spec", "before", "action")
    ):
        raise ValueError("预期商品、链接、规格或控件与配置不一致")
    if not expected:
        problems.append("缺少预期规格，请人工核对")
    shots, images, texts = row.get("shots", []), row.get("images", {}), row.get("text", {})
    if not isinstance(shots, list) or not isinstance(images, dict) or not isinstance(texts, dict):
        raise ValueError("截图或文字清单结构无效")

    # 只复制清单登记的证据。补拍后 images 可指向新的截图，旧 shots 仍保留。
    valid, seen = [], set()
    for shot in shots:
        if not isinstance(shot, dict) or not isinstance(shot.get("file"), str):
            problems.append("截图记录无效")
            continue
        file = shot["file"]
        seen.add(file)
        try:
            copy_evidence(job, root, pid, view, file, shot)
            valid.append(shot)
        except ERRORS as exc:
            problems.append(f"{shot.get('name', '截图')}：{exc}")

    copied = {s["file"] for s in valid}
    for label, file in list(images.items()):
        if isinstance(file, str) and file in copied:
            continue
        del images[label]
        if isinstance(file, str) and file in seen:
            continue  # 已校验失败的截图不能绕过原始摘要检查。
        try:
            shot = {"name": label, "file": file}
            copy_evidence(job, root, pid, view, file, shot)
            valid.append(shot)
            images[label] = file
            problems.append(f"{label}：缺少原始截图元数据，请复核补拍记录")
        except ERRORS as exc:
            problems.append(f"{label}：{exc}")
    for label, file in list(texts.items()):
        try:
            copy_evidence(job, root, pid, view, file)
        except ERRORS as exc:
            del texts[label]
            problems.append(f"文字 {label}：{exc}")
    missing = [key for key in REQUIRED if key not in images]
    if missing:
        problems.append("缺图：" + "、".join(missing))
    missing = [key for key in ("默认", "滚动后", "交互后") if key not in texts]
    if missing:
        problems.append("缺文字：" + "、".join(missing))
    row.update(shots=valid, images=images, text=texts)
    if problems:
        row["merge_issues"] = problems
    return row


def timestamp(value):
    if isinstance(value, str):
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if dt.tzinfo is not None:
            return dt
    raise ValueError("时间缺失或没有时区")


def merge(root, config):
    if not root.is_dir() or root == REPO or (REPO / "docs") in (root, *root.parents):
        raise ValueError("请指定已存在的私有轮次目录，禁止写入仓库根目录或公开目录")
    products = json.loads(read(config))["products"]
    ids = [p["id"] for p in products]
    if not ids or not all(isinstance(i, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,36}", i) for i in ids):
        raise ValueError("商品编号无效")
    if len(set(i.casefold() for i in ids)) != len(ids):
        raise ValueError("商品编号重复")
    output = root / MANIFEST
    old = read(output) if output.exists() or output.is_symlink() else None
    if old is not None and json.loads(old).get("merged_by") != "tools/merge.py":
        raise ValueError("已有其他来源的采集清单，请使用独立的轮次目录")
    result = dict(merged_by="tools/merge.py", source="Ego Lite", zone="Asia/Shanghai",
                  start=None, end=None, captures=[], jobs=[], issues=[])
    times = {"start": [], "end": []}
    for product in products:
        pid = product["id"]
        meta = {"product": pid, "status": "缺少任务", "issues": []}
        result["jobs"].append(meta)
        issues = meta["issues"]
        try:
            job = folder(root, "jobs", pid)
            handoff = job / "交接说明.md"
            if not handoff.is_symlink() and handoff.is_file():
                meta["handoff"] = handoff.relative_to(root).as_posix()
            data = json.loads(read(job / MANIFEST))
            # 非有限数或未配对的 Unicode 代理码只影响当前任务，不能拖累总清单。
            json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
            if not isinstance(data, dict) or not isinstance(data.get("captures"), list):
                raise ValueError("采集清单结构无效")
            if data.get("source") != "Ego Lite":
                raise ValueError("未确认来自 Ego Lite")
            rows = data["captures"]
            if any(not isinstance(r, dict) or r.get("product") != pid or r.get("viewport") not in VIEWS for r in rows):
                issues.append("已跳过归属或视口异常的记录")
            meta.update({k: data.get(k) for k in ("space", "page", "status", "start", "end")})
            for field in times:
                try:
                    times[field].append((timestamp(meta[field]), meta[field]))
                except ValueError:
                    issues.append(f"{field} 时间缺失或无效")
            for viewport in VIEWS:
                view = "x".join(map(str, viewport))
                matches = [r for r in rows if isinstance(r, dict) and r.get("product") == pid and r.get("viewport") == viewport]
                if len(matches) != 1:
                    issues.append(f"{view} 记录缺失或重复，请核对")
                    continue
                problems = []
                try:
                    result["captures"].append(merge_row(job, root, product, matches[0], problems))
                except ERRORS as exc:
                    problems.append(str(exc))
                issues.extend(f"{view} {p}" for p in problems)
        except ERRORS as exc:
            issues.append(f"采集清单不可用：{exc}")
        result["issues"].extend(f"{pid} {p}" for p in issues)
    for field, choose in (("start", min), ("end", max)):
        if times[field]:
            result[field] = choose(times[field])[1]
    count = sum(bool(row["images"]) for row in result["captures"])
    result["status"] = "无可用证据" if not count else "部分缺项" if result["issues"] else "待核对"
    new = (json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode()
    if old != new:
        if old is not None:
            archive = folder(root, "合并历史", create=True)
            store(archive / (hashlib.sha256(old).hexdigest() + ".json"), old)
        store(output, new, replace=old is not None)
    print(f"{result['status']}，有图记录 {count}/{len(ids)*len(VIEWS)}，详见轮次目录下的{MANIFEST}")
    for problem in result["issues"]:
        print(problem, file=sys.stderr)
    return 0 if count else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="包含 jobs/ 的私有轮次目录")
    parser.add_argument("--config", type=Path, default=REPO / "config/products.json")
    args = parser.parse_args()
    try:
        sys.exit(merge(args.root.expanduser().resolve(), args.config.expanduser()))
    except (*ERRORS, KeyError, AttributeError) as exc:
        parser.exit(2, f"无法合并：{exc}\n")
