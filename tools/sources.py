"""Materialise selected upstream GPL source files only, with Git blob checks."""
import hashlib
import json
import os
import io
from pathlib import Path, PurePosixPath
import subprocess
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
PINS = {
    'freekill-core': '61969e9ea932a208682e722b042190176641ef7d',
    'utility': 'eb79e51e5c597d37f1650de5b3ef78aa11ddf888',
    'gamemode': 'e1fcc5570973d81077576591046858758fbb7b65',
    'tenyear': '8a881b9ee3c622170be4c1b98fd511731ebc21a1',
}
DEPENDENCIES=json.loads((ROOT/'docs'/'tenyear-dependencies.json').read_text(encoding='utf-8'))
EXTRA={'yj','SP','shzl','mobile','ol','standard_ex'}
for pkg in sorted(EXTRA):
    detail=DEPENDENCIES['repositories'][pkg]
    PINS[pkg]=detail['revision']
ENV = dict(os.environ, GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1",
           GIT_TERMINAL_PROMPT="0", GIT_LFS_SKIP_SMUDGE="1")
def git(path, *args, data=None):
    return subprocess.run(["git", "-c", "credential.helper=", "-c", "core.autocrlf=false",
                           "-c", "protocol.version=0", *args], cwd=path, env=ENV, input=data,
                          check=True, stdout=subprocess.PIPE, timeout=100).stdout

def materialise(name, pin):
    remote = f"https://gitee.com/qsgs-fans/{name}.git"
    tree = ROOT / '.local' / name
    target = ROOT / 'vendor' / 'packages' / name
    if not tree.exists():
        with urlopen(remote + '/info/refs?service=git-upload-pack', timeout=10) as r:
            if b' filter ' not in r.read(1024):
                raise RuntimeError('Remote does not support partial fetch')
        with urlopen(remote[:-4] + '/raw/' + pin + '/LICENSE', timeout=10) as r:
            if b'GNU GENERAL PUBLIC LICENSE' not in r.read(256):
                raise RuntimeError('License not verified')
        tree.mkdir(parents=True)
        git(tree, 'init', '--quiet')
        git(tree, 'remote', 'add', 'origin', remote)
        git(tree, 'fetch', '--quiet', '--depth=1', '--filter=blob:none', '--no-tags', 'origin', pin)
        git(tree, 'update-ref', 'HEAD', pin)
    if git(tree, 'rev-parse', 'HEAD').decode().strip() != pin:
        raise RuntimeError('Unexpected upstream version')
    allowed=None
    if name in EXTRA:
        spec=DEPENDENCIES['repositories'][name]
        allowed={path:meta['blob'] for path,meta in spec['files'].items()}
        allowed.update({m['path']:m['blob'] for m in DEPENDENCIES['alternatives'] if m['repo']==name})
        extra = json.loads((ROOT/'docs'/'dynamic-deps.json').read_text('utf-8'))['repositories']
        if name in extra:
            if extra[name]['revision']!=pin:raise RuntimeError('dynamic versions differ')
            allowed.update({p:m['blob'] for p,m in extra[name]['files'].items()})
        allowed['LICENSE']=spec['licenseBlob']
    supplemental={}
    modules = json.loads((ROOT/'docs'/'mobile-modules.json').read_text('utf-8'))
    for spec in modules['groups'].values():
        if spec['repository']==name:
            if spec['revision']!=pin:raise RuntimeError('mobile versions differ')
            supplemental.update(spec['files'])
    if allowed:allowed.update(supplemental)
    wanted = {}
    for line in git(tree, 'ls-tree', '-rz', 'HEAD').split(b'\0'):
        if not line:
            continue
        meta, path = line.decode().split('\t', 1)
        parts = PurePosixPath(path).parts
        if (not parts or any(p in {'..', '.', 'audio','music','image','video','qml','test','tools','Fk','LunarLtk'} for p in parts)
            or Path(path).is_absolute() or '\\' in path or ':' in path or not meta.startswith('100644 blob ')):
            continue
        if allowed and path not in allowed:
            continue
        if name=='gamemode' and path not in supplemental and path not in ('LICENSE','README.md','pkg/gamemodes/1v2.lua','pkg/gamemodes/1v2_brawl.lua','pkg/gamemodes/rule_skills/1v2_brawl.lua','pkg/gamemodes/2v2.lua','pkg/gamemodes/rule_skills/2v2.lua'):
            continue
        if path.endswith('.lua') or path in ('LICENSE','README.md','lua/server/rpc/README.md','COPYING'):
            wanted[path] = meta.split()[-1]
    if any(wanted.get(path)!=oid for path,oid in supplemental.items()):
        raise RuntimeError('Unexpected mobile source or object ID')
    if allowed and allowed!=wanted:
        raise RuntimeError('unexpected file or Git object ID')
    if 'LICENSE' not in wanted:
        raise RuntimeError('Missing license')
    # Batch selected blobs only. Git's lazy checkout otherwise fetches files one by one.
    oids = list(dict.fromkeys(wanted.values()))
    for first in range(0,len(oids),300):
        batch = oids[first:first+300]
        git(tree, '-c','fetch.negotiationAlgorithm=noop','fetch', '--no-tags', '--quiet',
            '--no-write-fetch-head', '--no-recurse-submodules', '--no-auto-maintenance',
            '--filter=blob:none','--stdin','origin', data=('\n'.join(batch)+'\n').encode())
    stream = io.BytesIO(git(tree, 'cat-file', '--batch',data=('\n'.join(wanted.values())+'\n').encode()))
    for path, digest in wanted.items():
        oid, kind, length = stream.readline().decode().split()
        if oid != digest or kind != 'blob' or int(length) > 1000000:
            raise RuntimeError('unexpected object')
        raw = stream.read(int(length))
        if stream.read(1) != b'\n':
            raise RuntimeError('unexpected frame')
        if hashlib.sha1(f"blob {len(raw)}\0".encode()+raw).hexdigest() != digest:
            raise RuntimeError('Blob mismatch ' + path)
        out = target / path
        if out.exists() and out.read_bytes() != raw:
            raise RuntimeError('Local modification ' + path)
        out.parent.mkdir(parents=True, exist_ok=True)
        if not out.exists():
            out.write_bytes(raw)
    index = dict(origin=remote, revision=pin, files=wanted)
    (ROOT / 'vendor' / f'{name}.json').write_text(json.dumps(index,ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(name, pin, len(wanted), 'source and license files verified', flush=True)
if __name__ == '__main__':
    for name, pin in PINS.items():
        materialise(name, pin)
