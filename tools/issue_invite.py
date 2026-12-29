# SPDX-License-Identifier: GPL-3.0-or-later
"""Initialize a new, project-private invitation file. Never overwrite an existing one."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import secrets
import sys

from server.account_store import ITERATIONS, _private
from server.account_service import PROJECT, _location


def generate(folder):
    folder=_location(folder,PROJECT)
    if folder.parts[len(PROJECT.parts)] != ".local":
        raise ValueError("Use a private directory under .local")
    folder.mkdir(mode=0o700,parents=True,exist_ok=True)
    _private(folder,folder=True)
    code=f"{secrets.randbelow(100_000_000):08d}"
    salt=secrets.token_bytes(16)
    digest=hashlib.pbkdf2_hmac("sha256",code.encode("ascii"),salt,ITERATIONS)
    fd=os.open(folder/"invite.json",os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    with os.fdopen(fd,"w",encoding="utf-8") as out:
        json.dump({"salt":salt.hex(),"digest":digest.hex()},out)
    return code


if __name__=="__main__":
    cli=argparse.ArgumentParser(description="初始化专用账号目录，邀请码只显示一次")
    cli.add_argument("--folder",type=Path,default=PROJECT/".local"/"accounts")
    args=cli.parse_args()
    if not sys.stdout.isatty():
        cli.error("请直接在私有交互终端运行，不要重定向到日志。")
    try:
        value=generate(args.folder)
    except (OSError,ValueError):
        cli.error("请检查目录权限并确保没有旧邀请码，不会覆盖已有文件。")
    print("请私下保存八位邀请码",value)
