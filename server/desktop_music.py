# SPDX-License-Identifier: GPL-3.0-or-later
"""Optional, one-file pointer to an owner's local client library. No cloud playback."""
import argparse
import hashlib
import json
import os
from pathlib import Path
from .local_art import safe_item

CONFIG = Path(__file__).resolve().parents[1] / ".local" / "client-track.json"
ROUTE = "/_local/desktop-track"
LIMIT = 16 * 1024 * 1024


def _read(path):
    if (not path.is_absolute() or str(path).startswith(("\\\\", "//"))
            or tuple(v.casefold() for v in path.parts[-3:]) != ("audio","system","bgm.mp3")
            or path.resolve(strict=True) != path or not safe_item(path)):
        raise ValueError("Invalid local client path")
    info=path.lstat()
    if not 32 < info.st_size <= LIMIT:
        raise ValueError("Invalid track size")
    with path.open("rb") as handle:
        if not os.path.samestat(info,os.fstat(handle.fileno())):
            raise ValueError("Track changed")
        data=handle.read(LIMIT+1)
    if len(data)!=info.st_size or not (data.startswith(b"ID3") or
            data[0]==255 and data[1]&0xe0==0xe0):
        raise ValueError("Invalid client track")
    return data


def remember(path, config=CONFIG):
    """Record a local reference and its digest, never copy music into a pack."""
    data=_read(path)
    value={"path":str(path),"sha256":hashlib.sha256(data).hexdigest()}
    config.parent.mkdir(mode=0o700,exist_ok=True)
    if config.parent.resolve(strict=True)!=config.parent or not safe_item(config.parent,True):
        raise ValueError("Invalid configuration directory")
    if config.exists():
        if safe_item(config) and config.stat().st_size<=4096 and json.loads(config.read_text("utf8"))==value:
            return
        raise ValueError("The configured client track already exists. Remove the old pointer to change it.")
    with config.open("x",encoding="utf8") as output:
        json.dump(value,output)


def response(request, respond, config=CONFIG):
    # Never use URLs, user-provided paths, referrers or query arguments to select a file.
    h=request.headers
    if (request.path!=ROUTE or h.get_all("X-Moonlit-Desktop")!=["1"]
            or h.get_all("Sec-Fetch-Site")!=["same-origin"]
            or h.get_all("Origin") not in ([],["http://"+h["Host"]])):
        return respond(403)
    try:
        if (not safe_item(config,False) or config.stat().st_size>4096
                or config.resolve(strict=True)!=config):
            raise ValueError
        item=json.loads(config.read_text("utf8"))
        data=_read(Path(item["path"]))
        if hashlib.sha256(data).hexdigest()!=item["sha256"]:
            raise ValueError
    except (OSError,ValueError,KeyError,TypeError,RecursionError):
        return respond(404)
    return respond(200,data,"audio/mpeg",{"Cache-Control":"private, no-store"})


if __name__=="__main__":
    parser=argparse.ArgumentParser(description="只将本人已授权客户端的本机音轨关联到当前电脑")
    parser.add_argument("file",type=Path)
    args=parser.parse_args()
    try:
        remember(args.file)
    except (OSError,ValueError):
        parser.error("请检查本机 audio/system/bgm.mp3 的路径、权限和文件，已有不同的关联时请先移除旧指针。")
    print("已关联客户端音乐，仅本机手动载入。")
