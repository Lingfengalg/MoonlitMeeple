# SPDX-License-Identifier: GPL-3.0-or-later
"""An opt-in SSH-only transport with no server TCP listener."""
from contextlib import asynccontextmanager
import os
from pathlib import Path
import socket
import stat
import sys
import tempfile


def supported():
    return sys.platform.startswith("linux") and hasattr(socket, "AF_UNIX")


def owner_directory(path, uid):
    info = path.lstat()
    if (not stat.S_ISDIR(info.st_mode) or path.resolve(strict=True) != path
            or info.st_uid != uid or info.st_mode & 0o022):
        raise ValueError("Please choose an owner-controlled, non-writable-by-others directory.")


def stop_marker(base, port, ssh_only):
    prefix = "stop-ssh-" if ssh_only else "stop-"
    return base / ".local" / f"{prefix}{port}"


@asynccontextmanager
async def listening(hub, base, ssh_only):
    if not ssh_only:
        async with hub.listener() as endpoint:
            if not endpoint.sockets or any(sock.getsockname()[0] != "127.0.0.1" for sock in endpoint.sockets):
                raise RuntimeError("Unexpected network binding.")
            yield None
        return

    if not supported():
        raise ValueError("SSH-only transport requires Linux and a Unix socket.")
    uid = os.geteuid()
    owner_directory(base, uid)
    private = base / ".local"
    private.mkdir(mode=0o700, exist_ok=True)
    owner_directory(private, uid)
    # Never ask asyncio to bind a pre-existing name. It may unlink stale sockets.
    directory = Path(tempfile.mkdtemp(prefix="ssh-", dir=private))
    path = directory / "room.sock"
    identity = None
    try:
        owner_directory(directory, uid)
        if directory.lstat().st_mode & 0o077 or len(os.fsencode(path)) > 103:
            raise ValueError("Choose a shorter, private release directory.")
        async with hub.listener(socket_path=str(path)) as endpoint:
            info = path.lstat()
            if (not stat.S_ISSOCK(info.st_mode) or info.st_uid != uid or not endpoint.sockets
                    or any(s.family != socket.AF_UNIX or s.getsockname() != str(path)
                           for s in endpoint.sockets)):
                raise RuntimeError("Unexpected private socket.")
            identity = info
            path.chmod(0o600)
            yield path
    finally:
        # Python 3.13+ may have removed the socket already. On 3.12 only
        # retire this listener's own inode; never remove a replacement file.
        try:
            if identity is not None and os.path.samestat(identity, path.lstat()):
                path.unlink()
        except FileNotFoundError:
            pass
        try:
            directory.rmdir()
        except OSError:
            pass
