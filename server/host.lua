-- SPDX-License-Identifier: GPL-3.0-or-later
-- Windows host for the unmodified FreeKill scheduler. One Lua VM per table.
-- The module loader sees only files already pinned and checked in Python.
local sources, micros, record, opts = ...
local native_load, preload = load, package.preload
local core = "packages/freekill-core"
local here = core
local dirs = {}
local function noop() end
local function index(path)
  local dir, name = path:match("^(.*)/([^/]+)$")
  if not dir then dir, name = "",path end
  if not dirs[dir] then
    dirs[dir] = {}
    if dir ~= "" then index(dir) end
  end
  dirs[dir][name] = true
end
for name in pairs(sources) do index(name) end
local function resolve(base, path)
  assert(type(path)=="string" and not path:find('[:\\%z]'),"invalid path")
  local t = {}
  for part in (base.."/"..path):gmatch("[^/]+") do
    if part == ".." then assert(#t>0,"outside package root") table.remove(t)
    elseif part ~= "." then t[#t+1]=part end
  end
  return table.concat(t,"/")
end
local function chunk(file)
  local raw = assert(sources[file],"missing Lua source: "..file)
  return assert(native_load(raw, "@"..file,"t"))
end
package.searchers = {package.searchers[1],function(name)
  local slug = name:gsub("%.","/")
  for _,root in ipairs({"",core.."/",core.."/lua/",core.."/lua/lib/"}) do
    for _,suffix in ipairs({".lua","/init.lua"}) do
      local file = root..slug..suffix
      if sources[file] then return chunk(file), file end
    end
  end
  return "not in local module list: "..name
end}
package.cpath = ""
package.loadlib = nil
package.loaded.python = nil
python = nil
local function cd(path)
  local next_dir = resolve(here,path)
  assert(dirs[next_dir],"missing directory "..path)
  here = next_dir
  return true
end
local function ls(path)
  local r = {}
  for key in pairs(dirs[resolve(here,path)] or {}) do r[#r+1] = key end
  table.sort(r)
  return r
end
local function readfile(path)
  local name = resolve(here,path)
  if not sources[name] then name=resolve(core,path) end
  return chunk(name)()
end
dofile=readfile
loadfile=nil
preload.debugger = function() return noop end
preload.socket = function() return { gettime=function() return micros()/1000000 end } end
preload.lfs = function() return {} end
preload["server.rpc.stdio"] = function() return {} end
preload["server.rpc.dispatchers"] = function() return {} end
preload["server.rpc.jsonrpc"] = function() return {request=function(method) error("unexpected native RPC "..method) end} end
preload["packages.freekill-core.test"] = function() return Package:new("test_p_0",Package.SpecialPack) end
-- A pair of upstream mode modules are loaded without QML or the rest of the extension.
if #opts.dependencies>0 then
  sources["packages/dependencies/init.lua"]="-- preload"
  index("packages/dependencies/init.lua")
  preload["packages.dependencies"]=function()
    local ext=Package:new("dependencies",Package.GeneralPack)
    for _,entry in ipairs(opts.dependencies) do
      local skel=require(entry.module)
      assert(skel.name==entry.name,"dependency mismatch: "..entry.name)
      ext:loadSkillSkels{skel}
    end
    if sources["packages/dependencies/xushi.lua"] then
      require("packages.dependencies.xushi")(ext)
      ext.generals[#ext.generals].hidden=true
      Fk:loadTranslationTable{["xushi"]="徐氏"}
    end
    return ext
  end
end
preload["packages.gamemode"] = function()
  local ext = Package:new("gamemode", Package.SpecialPack)
  ext:loadSkillSkels{(require "packages.gamemode.pkg.gamemodes.rule_skills.2v2")}
  ext:addGameMode(require "packages.gamemode.pkg.gamemodes.1v2")
  ext:addGameMode(require "packages.gamemode.pkg.gamemodes.2v2")
  if opts.mode=="brawl" then
    ext:loadSkillSkels{(require "packages.gamemode.pkg.gamemodes.rule_skills.1v2_brawl")}
    ext:addGameMode(require "packages.gamemode.pkg.gamemodes.1v2_brawl")
  end
  if opts.pack=="mobile" or opts.pack=="fusion" then
    return {ext, (require "packages.gamemode.pkg.derived_cards")}
  end
  return ext
end
sources["packages/gamemode/init.lua"]="-- preload"
index("packages/gamemode/init.lua")
os.getenv = function() return nil end
fk = require "server.rpc.fk"
fk.QmlBackend_cd, fk.QmlBackend_ls = cd,ls
fk.QmlBackend_pwd = function() return "/game/"..here end
fk.QmlBackend_exists = function(path)
  local file = resolve(here,path)
  return sources[file]~=nil or dirs[file]~=nil
end
fk.QmlBackend_isDir = function(path) return dirs[resolve(here,path)]~=nil end
fk.GetMicroSecond = function() return micros() end
fk.GetDisabledPacks = function() return "[]" end
local function log(level)
  return function(fmt,...)
    local text = tostring(fmt)
    if select("#",...)>0 then text = string.format(text,...) end
    record(level,text)
  end
end
fk.qCritical=log("error")
fk.qWarning=log("warn")
fk.qDebug=noop
fk.qInfo=log("info")
print=noop
-- No process, environment, disk, debugger or network access from extensions.
io = {open=function() return nil end}
os = {time=os.time, date=os.date, clock=os.clock, difftime=os.difftime}
for _,name in ipairs({"io","os","package","debug"}) do package.loaded[name]=nil end
local saved_debug=debug
local create=coroutine.create
local deadline
local function check()
  if deadline and micros() > deadline then error("single step time budget exceeded") end
end
coroutine.create=function(fn)
  local thread=create(fn)
  saved_debug.sethook(thread,check,"",100000)
  return thread
end
debug = {traceback=debug.traceback, getinfo=debug.getinfo, debug=noop}
local seed=opts.seed
local real_time=os.time
if seed then
  -- Stable starting clock for the engine's per-room seed. Keep elapsed time real.
  local origin=real_time()
  os.time=function(t) if t then return real_time(t) end return 1767000000+real_time()-origin end
end
dofile "lua/freekill.lua"
dofile "lua/server/scheduler.lua"
load=nil
dbg=noop
if sources["packages/dependencies/xushi.lua"] then
  assert(Fk.generals.xushi and Fk.generals.xushi.hidden,"Xu Shi transformation unavailable")
end
for _,d in ipairs(opts.dependencies) do
  assert(Fk.skills[d.name],"missing upstream dependency: "..d.name)
end
if not seed then math.randomseed(opts.entropy) end
if seed then
  math.randomseed(seed)
  -- Lua hash iteration can differ between processes. Stabilise the unshuffled
  -- roster in reproducible test mode, then let FreeKill shuffle it normally.
  local function ordered(t)
    local keys={}
    for k in next,t do keys[#keys+1]=k end
    table.sort(keys)
    local i=0
    return function() i=i+1 local k=keys[i] if k then return k,t[k] end end
  end
  setmetatable(Fk.generals,{__pairs=ordered})
end

local mode = ({role="aaa_role_mode",landlord="m_1v2_mode",duo="m_2v2_mode",brawl="brawl_mode"})[opts.mode]
assert(Fk.game_modes[mode], "mode unavailable")
local settings = {
  gameMode=mode, enableFreeAssign=opts.free and opts.mode=="role" or false, enableDeputy=false, disableSameConvert=true,
  disabledPack={"test_p_0","tenyear_test"}, disabledGenerals={},
  generalNum=3,generalTimeout=opts.timeout,luckTime=0,
  addLordSkill=opts.mode=="brawl",noRebelReward=true,buddyRebel=false,enable2v2BP=false,
  enable2v2FirstSeatSwap=false, password="",enableObserverViewCard=false,
}
-- Exclude unresolved declarations through FreeKill's normal ban list.
-- The 2v2 helper also consults the hidden flag on its candidate pool.
local function unresolved(key,depth)
  if type(key)~="string" then return false end
  if not Fk.skills[key] then return true end
  if depth==0 then return false end
  local skel=Fk.skill_skels[key] or Fk.skills[key].skeleton
  if not skel then return false end
  for _,group in ipairs({skel.related_skills or {},skel.add_skills or {}}) do
    for _,child in ipairs(group) do if unresolved(child,depth-1) then return true end end
  end
  return false
end
-- Historical/literary roster. Keep guest IP and contemporary creator crossovers
-- out of all playable pools. The original GPL source files remain unchanged.
local omitted = {ggbond=true,ice_sword_girl=true,khan=true,princess_phoebe=true,
  taoshen=true,tengjiananhai=true,wuming=true,zhutiexiong=true}
for key,g in pairs(Fk.generals) do
  local missing=omitted[key] or false
  for _,s in ipairs(g.other_skills or {}) do
    if type(s)=="string" and not Fk.skills[s] then missing=true end
  end
  for _,entry in ipairs(g.all_skills or {}) do
    if unresolved(entry[1],2) then missing=true end
  end
  if missing or table.contains(settings.disabledPack,g.package.name) then
    table.insert(settings.disabledGenerals,key)
    g.hidden=true
  end
end
local users = {}
local avatars={"caocao","sunquan","liubei"}
for index,p in ipairs(opts.players) do
  users[index]={connId=p.id,id=p.id,screenName=p.name,avatar=opts.mode=="brawl" and avatars[p.id] or "",totalGameTime=0,
    gameData={0,0,0},state=p.ai and fk.Player_Robot or fk.Player_Online}
end
local native = fk.Room{id=1,ownerId=opts.host or users[1].id,timeout=opts.timeout,
  settings=cbor.encode(settings),players=users}
local H={note=record,native=native, pending={}, revealed={}, seq=0, room=nil, over=false, winners={},notes={},opts=opts}
local function save_room() H.room=GetRoom(1) or H.room end
function native:delay(ms) H.delay=ms end
function native:gameOver() H.over=true end
function native:setRequestTimer(ms) H.timer=micros()+ms*1000 end
function native:destroyRequestTimer() H.timer=nil end
function native:getSessionId() return 0 end
native.updatePlayerWinRate=noop
native.updateGeneralWinRate=noop
native.decreaseRefCount=noop
native.saveGlobalState=noop
native.getGlobalSaveState=noop
native.getSessionData=noop
native.setSessionData=noop
for _,p in ipairs(native.players) do
  function p:thinking() return self.busy or false end
  function p:setThinking(value)
    self.busy=value
    if not value then H.pending[self.id]=nil self.answer=nil if self.retired then self.state=fk.Player_Robot end end
  end
  p.saveState,p.saveGlobalState,p.getSaveState,p.getGlobalSaveState=noop,noop,noop,noop
  p.emitKick,p.setDied=noop,noop
  function p:doRequest(cmd,raw,timeout,ts)
    save_room()
    if self.state~=fk.Player_Online then return end
    if cmd=="EmptyRequest" then self.answer="__cancel" return end
    H.seq=H.seq+1
    local data = H.room.current_request.data[self.id]
    -- Yufeng sends an empty board to all seats but consumes only the current
    -- skill user's answer. Spectators return the upstream default immediately.
    if cmd=="MiniGame" and data and data.type=="mobile__yufeng" and
        H.room.current and H.room.current.id~=self.id then self.answer="__cancel" return end
    H.pending[self.id]={id=H.seq,windowId=H.seq,cmd=cmd,data=data,player=H.room:getPlayerById(self.id),
      controller=self, selected={}, timeout=timeout, started=micros()}
  end
  function p:waitForReply()
    if self.answer then local ret=self.answer self.answer=nil return ret end
    return "__notready"
  end
  function p:doNotify(cmd,raw)
    save_room()
    if cmd=="PropertyUpdate" then
      local update=cbor.decode(raw)
      if update[2]=="general" then
        H.revealed[self.id]=H.revealed[self.id] or {}
        H.revealed[self.id][update[1]]=update[3]
      end
    end
    if cmd=="GameOver" and not H.gotWinners then
      H.gotWinners=true
      local win=cbor.decode(raw)
      for id in win:gmatch("%-?%d+") do table.insert(H.winners,tonumber(id)) end
    end
    if H.notify then H.notify(self.id,cmd,raw,self.id==users[1].id) end
  end
end
InitScheduler({getRoom=function() return native end,isConsoleStart=function() return true end},{})
-- A practice AI voluntarily ends its Play phase after one normal proposal.
-- Leave the upstream bot's responses, rescues and mandatory choices intact.
local reduced={}
local function practiceBots()
  if not opts.practice or not H.room.players then return end
  for _,spec in ipairs(opts.players) do
    if spec.ai then
      local p=H.room:getPlayerById(spec.id)
      local agent=p and p.ai
      if agent and not reduced[agent] then
        reduced[agent]=true
        local normal,last=agent.makeReply,nil
        agent.makeReply=function(self,...)
          if self.command=="PlayCard" and H.room.current==p then
            local current=H.room.logic:getCurrentEvent()
            local phase=current and current:findParent(GameEvent.Phase,true)
            local token=phase and phase.id or ("round:"..tostring(H.room:getBanner("RoundCount")))
            if token==last then
              H.practiceEnds=(H.practiceEnds or 0)+1
              return "__cancel"
            end
            last=token
          end
          return normal(self,...)
        end
      end
    end
  end
end
function H.step(reason)
  H.delay=nil
  deadline=micros()+4000000
  saved_debug.sethook(check,"",100000)
  if not H.room then HandleRequest("-1,1,newroom") else
    if ResumeRoom(1,reason) then H.over=true end
  end
  saved_debug.sethook()
  deadline=nil
  save_room()
  assert(H.room,"room startup failed")
  if opts.practice and not H.over then practiceBots() end
  if H.over then H.pending={} end
end
function H.enter(id)
  RoomInstance=H.room
  Self=H.room and H.room:getPlayerById(id)
end
function H.leave() RoomInstance=nil Self=nil end
function H.send(req,reply)
  req.controller.answer=(reply==nil or reply=="" or reply=="__cancel") and "__cancel" or cbor.encode(reply)
  H.leave()
  H.step("reply")
end
function H.retire(id)
  for _,controller in ipairs(native.players) do
    if controller.id==id then
      controller.retired=true
      if not H.pending[id] then controller.state=fk.Player_Robot end
    end
  end
end
function H.auto(id)
  local req=assert(H.pending[id])
  local p=req.player
  H.enter(id)
  p.ai.command,p.ai.data=req.cmd,req.data
  local ok,ret
  if req.cmd=="AskForUseActiveSkill" and req.data[2]=="#m_2v2_choose_buddy" then
    ok,ret=true,"__cancel" -- let the mode assign a random teammate
  else ok,ret=pcall(p.ai.makeReply,p.ai) end
  if not ok then record("warn",tostring(ret)) ret="__cancel" end
  H.send(req,ret)
end
function H.diagnose()
  local r={pending={},players={},modes={},generalCount=0,cardCount=#Fk.cards,packages=Fk.extension_names}
  for k,v in pairs(Fk.generals) do r.generalCount=r.generalCount+1 end
  for name in pairs(Fk.game_modes) do table.insert(r.modes,name) end
  for i,req in pairs(H.pending) do
    local ok,data=pcall(json.encode,req.data)
    table.insert(r.pending,{i,req.cmd,ok and data or "complex"})
  end
  if H.room then
    for _,q in ipairs(H.room.players) do table.insert(r.players,{q.id,q.general,q.hp,q.role}) end
  end
  return json.encode(r)
end
return H
