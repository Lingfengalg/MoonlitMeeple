# SPDX-License-Identifier: GPL-3.0-or-later
"""Inspect or copy the owner's selected directory of authorized FreeKill images only."""
import argparse
import hashlib
import json
from pathlib import Path
import tempfile
from datetime import datetime, timezone

from server.local_art import BASE, DEFAULT, Library, read_local, safe_item
from server.art_catalog import catalog


def install(folder, target=DEFAULT):
    """Copy approved image types only. Never install client software, audio or scripts."""
    source = Path(folder).absolute()
    target = Path(target).absolute()
    if not source.is_dir() or not safe_item(source, True) or source.resolve() != source:
        raise ValueError("请选择普通目录。ZIP 可在浏览器中选择。")
    if target.is_relative_to(source) or source.is_relative_to(target):
        raise ValueError("目录不可重叠。已放入本机资源目录的包只需重新检查。")
    if target.resolve() != target:
        raise ValueError("目标目录不能是链接。")
    data = Library(source).scan()
    if not data.selected:
        raise ValueError("所选目录没有匹配到有效图片，未写入任何资源。")
    target.mkdir(parents=True, exist_ok=True)
    if not safe_item(target, True) or not safe_item(target.parent, True):
        raise ValueError("目标目录不能是链接。")
    identity = hashlib.sha256()
    for key, pic in sorted(data.selected.items()):
        identity.update((key + "=" + pic.digest + "\n").encode("utf-8"))
    final = target / ("pack-" + identity.hexdigest()[:20])
    if final.exists():
        check = Library(final).scan()
        if ({k: p.digest for k, p in check.selected.items()} !=
                {k: p.digest for k, p in data.selected.items()}):
            raise ValueError("同名本机包内容不同，现有文件未改动。")
        return final.name, False
    # Write only fresh paths in a generated directory. On any error the old
    # collection remains usable. Relative names came from real directory entries.
    with tempfile.TemporaryDirectory(dir=target.parent, prefix=".art-stage-") as staging:
        stage = Path(staging).resolve()
        if stage.parent != target.parent or final.parent != target:
            raise ValueError("请核对目标文件夹。")
        new = stage / final.name
        for pic in data.selected.values():
            raw = read_local(source, pic.path)
            if hashlib.sha256(raw).hexdigest() != pic.digest:
                raise ValueError("读取过程中图片有变化，未安装。")
            dest = new / pic.path.relative_to(source)
            if not dest.is_relative_to(new):
                raise ValueError("不安全的资源路径。")
            dest.parent.mkdir(parents=True, exist_ok=True)
            with dest.open("xb") as handle:
                handle.write(raw)
        if new.resolve().parent != stage or final.exists():
            raise ValueError("目标目录已变化。")
        new.rename(final)
    return final.name, True


def main():
    cli = argparse.ArgumentParser(description="本机新月杀资源核对，默认不复制。")
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument("--check", type=Path, help="仅检查指定目录，不复制")
    mode.add_argument("--copy-from", type=Path, help="从你有权使用的文件夹复制通过检查的匹配图片")
    cli.add_argument("--report", action="store_true", help="保存私有 JSON 核对结果")
    args = cli.parse_args()
    try:
        if args.copy_from:
            name, created = install(args.copy_from)
            print("已安装" if created else "已存在", name)
        data = Library(args.check or DEFAULT).scan().report()
    except (OSError, OverflowError, ValueError) as error:
        cli.error(str(error))
    print("本机匹配", data["selected"], "项，独立图像", data["uniqueImages"],
          "张，内容与固定版本一致", len(data["matchedBlob"]), "项")
    for key, info in data["pools"].items():
        print(key, f"{info['matched']}/{info['total']}", "仅头像", info["avatarOnly"],
              "回退", info["fallback"], "上游主图路径", info["upstream"])
    for key in ("cards", "skills"):
        print(key, str(data[key]["matched"]) + "/" + str(data[key]["total"]))
    print("异常及重复", data["issues"])
    if args.report:
        folder = BASE / ".local" / "private-art-reports"
        if folder.resolve() != folder:
            cli.error("报告目录不能是链接。")
        folder.mkdir(parents=True, exist_ok=True)
        when = datetime.now(timezone.utc)
        dest = folder / when.strftime("art-%Y%m%d-%H%M%S-%f.json")
        data["timeUTC"] = when.isoformat()
        data["inspected"] = "selected folder" if args.check else "local resource_pak"
        data["measurement"] = "validated file structure, not a browser pixel decode"
        data["labels"] = catalog()["labels"]
        data["missingFromIndex"] = [key for key in catalog()["groups"]["fusion"]
                                   if key not in catalog()["blobs"]]
        with dest.open("x", encoding="utf-8", newline="\n") as handle:
            json.dump(data, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        print("私有报告", dest.relative_to(BASE))


if __name__ == "__main__":
    main()
