# SPDX-License-Identifier: GPL-3.0-or-later
"""Narrow, dated changes applied to pinned Lua text in memory only.
The shipped vendor tree and its object IDs are unchanged.
"""
import hashlib


def apply_patches(scripts):
    # 2026-12-27. Sun He / Chan Chu. Upstream Request asserts that its
    # recipients aren't empty. Skip only the request if nobody has cards.
    # Keep the upstream tie, HP loss, reclaim and follow-up exactly as written.
    key="packages/tenyear/pkg/tenyear_huicui/skills/chanchu.lua"
    code=scripts[key]
    raw=code.encode("utf8")
    digest=hashlib.sha1(f"blob {len(raw)}\0".encode()+raw).hexdigest()
    if digest!="0e8b665cf46abb41d0404be338f5809e3727341b":
        raise RuntimeError("Review Chan Chu adapter for this source revision")
    changes=[
        ('local req = Request:new(targets, "AskForUseActiveSkill")',
         'local req\n    if #targets>0 then\n    req = Request:new(targets, "AskForUseActiveSkill")'),
        ('req:setData(p, extraData)','req:setData(p, table.simpleClone(extraData))'),
        ('req:ask()','req:ask()\n    end'),
    ]
    for old,new in changes:
        if code.count(old)!=1:raise RuntimeError("Ambiguous patch context")
        code=code.replace(old,new)
    scripts[key]=code

    # 2026-12-27. Hui Tuo AI may be invoked through a borrowed skill under
    # another event. Read the enclosing damage instead of the innermost event.
    # This affects AI evaluation only. The original effect resolves unchanged.
    key="packages/yj/pkg/yj2015/skills/huituo.lua"
    code=scripts[key]
    raw=code.encode("utf8")
    digest=hashlib.sha1(f"blob {len(raw)}\0".encode()+raw).hexdigest()
    old="local data = ai.room.logic:getCurrentEvent().data"
    if digest!="5ee8e5cd25e53a3a4892c1a12d07c848d0cc3728" or code.count(old)!=1:
        raise RuntimeError("Review Hui Tuo AI adapter for this source revision")
    scripts[key]=code.replace(old,
        "local ev = ai.room.logic:getCurrentEvent():findParent(GameEvent.Damage, true)\n"
        "    if not ev or not ev.data.damage then return {} end\n"
        "    local data = ev.data")
