// The game: loads a world (premade, a player's room, or a Studio test), then runs the play loop.
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { requireAccount, ME, setPlaying, onBanned } from '../core/auth.js';
import { OFFLINE } from '../core/config.js';
import { $, el, esc, toast, modal, avatarColor, initials } from '../core/ui.js';
import * as S from '../core/settings-store.js';
import { applyDeviceClass, isMobile } from '../core/device.js';
import { getRoom, getRoomData, addVisit } from '../core/rooms.js';
import { relation, sendRequest, accept } from '../core/friends.js';
import { premade, thumbFor } from '../worlds/index.js';
import { World } from '../engine/world.js';
import { graphicsNeed, graphicsProblem } from '../engine/gpu.js';
import { FollowCamera } from '../engine/camera.js';
import { Input } from '../engine/input.js';
import { TouchControls } from '../engine/touch.js';
import { Player } from '../engine/player.js';
import { Audio } from '../engine/audio.js';
import { WeatherFX } from '../engine/weather-fx.js';
import { preload, EMOTES, emoteItem } from '../engine/character.js';
import { Tools } from '../engine/tools.js';
import { GuiLayer } from '../core/gui.js';
import { ScriptHost } from '../scripting/sandbox.js';
import { Vehicles } from '../engine/vehicles.js';
import { VehicleNet } from '../engine/vehicle-net.js';
import { Crafts, CraftNet } from '../engine/crafts.js';
import { Airport } from '../engine/airport.js';
import { House } from '../engine/house.js';
import { HouseParty } from '../engine/house-party.js';
import { buildHome, pickHome, HOMES } from '../worlds/homes.js';
import * as daily from '../core/daily.js';
import { Npcs } from '../engine/npcs.js';
import { gameData } from '../core/gamedata.js';
import { watchWallet, earnForPlaying, EARN_EVERY, ownedAvatars } from '../core/wallet.js';
import { listPasses, myPassesIn, buyPassFlow } from '../core/passes.js';
import { partyPlaying, followLeader } from '../core/party.js';
import { serverKey, pickServer, joinProblem, getServer, watchServer, setMeta, ServerChannel, watchInvites, dismissInvite, invite, kick, linkFor } from '../core/servers.js';
import { listFriends } from '../core/friends.js';
import { reportDialog, isAdmin } from '../core/moderation.js';
import { StreamCaster, StreamViewer, streamBlocked } from '../engine/stream.js';
import { Pet, PETS, petItem } from '../engine/pets.js';
import { accessOf, askAccess, linkKey, useLink, sayWho } from '../core/access.js';
import * as fb from '../core/firebase.js';
const { val } = fb;

const qs = new URLSearchParams(location.search);
const loadBar = $('#loadBar'), loadStep = $('#loadStep');
const progress = (k, text) => { loadBar.style.width = Math.round(k * 100) + '%'; if (text) loadStep.textContent = text; };

// the link's key stays in the address, so invites and rejoining carry it
const keepKey = k => { const u = new URL(location.href); u.searchParams.set('k', k); history.replaceState(null, '', u); };
async function loadDef() {
  if (qs.get('world')) {
    const w = premade(qs.get('world'));
    if (!w) throw new Error('That world doesn’t exist.');
    return { key: 'w_' + w.id, name: w.name, desc: w.desc, thumb: thumbFor(w.id), gradient: w.gradient, def: w.build(), maxPlayers: w.players, back: '/index.html' };
  }
  if (qs.get('room')) {
    const id = qs.get('room'), room = await getRoom(id);
    if (room?.modHidden) throw new Error('This room was taken down by Playerr’s moderators.');
    if (!room || (room.hidden && room.owner !== ME.pid)) throw new Error('This room isn’t available. It may have been deleted, or its owner deactivated their account.');
    const data = await getRoomData(id, room, qs.get('k')).catch(() => { throw new Error({ link: 'You need this room’s link to come in. Ask its owner for it (an old link may have been replaced).', friends: 'This room is for its owner’s friends only.' }[accessOf(room)] || 'This room is private.'); });
    if (!data) throw new Error('This room has nothing in it yet.');
    if (room.owner === ME.pid && accessOf(room) === 'link') linkKey(id).then(keepKey).catch(() => {});
    return { key: id, room, name: room.name, desc: room.desc, thumb: room.thumb, def: data, maxPlayers: room.maxPlayers || 20, back: '/room.html?id=' + id + (qs.get('k') ? '&k=' + encodeURIComponent(qs.get('k')) : '') };
  }
  if (qs.get('house')) {                                   // someone's house (?house=<player id>, or "me")
    const pid = qs.get('house') === 'me' || OFFLINE ? ME.pid || 'me' : qs.get('house'), mine = pid === (ME.pid || 'me');
    let h = null;
    if (OFFLINE) h = { d: localStorage.getItem('playerr.house') };
    else {
      if (!/^[a-z0-9]{16}$/.test(pid)) throw new Error('That house doesn’t exist.');
      await sayWho(); if (!mine) await useLink('h_' + pid, qs.get('k'));
      try { h = await val('houses/' + pid); } catch { throw new Error('You can’t come in. This house is private, friends only, or needs a newer link from its owner.'); }
      if (mine && !h) await fb.update(fb.r('houses/' + pid), h = { n: ME.profile.username, access: 'friends', t: Date.now() }).catch(e => console.warn('[Playerr] house', e.message));
      if (!h) throw new Error('This player hasn’t opened their house yet.');
    }
    const n = mine ? ME.profile.username : h.n || 'Someone', owned = OFFLINE ? new Proxy({}, { get: () => true }) : await val('ownedAvatars/' + pid).catch(() => null), pick = pickHome(h.d, owned);
    return { key: 'h_' + pid, house: { pid, mine, data: h, ...pick }, name: mine ? 'Your house' : `${n}’s house`, desc: `${HOMES[pick.design].name} · ` + (mine ? 'Decorate it, invite friends, take the yacht out.' : `You’re visiting ${n}.`), gradient: 'linear-gradient(135deg,#1d3a5f,#c98a52 60%,#f2d3a2)', def: buildHome(pick), maxPlayers: 12, back: '/index.html' };
  }
  if (qs.get('test')) {
    const t = JSON.parse(sessionStorage.getItem('playerr.test') || 'null');
    if (!t) throw new Error('Nothing to test — open this from Studio.');
    return { key: 'test_' + (ME.pid || 'x'), name: (t.name || 'Untitled') + ' (test)', desc: 'Testing your room from Studio. Only you are here.', def: t.world, test: true, maxPlayers: 1, back: null };
  }
  return { key: 'w_island', ...await (async () => { const w = premade('island'); return { name: w.name, desc: w.desc, def: w.build(), thumb: thumbFor('island'), maxPlayers: 30 }; })(), back: '/index.html' };
}

async function main() {
  await requireAccount();
  applyDeviceClass();
  if (qs.get('watch')) return watchStream(qs.get('watch'));
  let src;
  try { src = await loadDef(); } catch (e) { return fail(e.message); }
  document.title = src.name + ' · Playerr';
  $('#loadName').textContent = src.name; $('#loadDesc').textContent = src.desc || '';
  if (src.thumb) $('#loading').style.backgroundImage = `url("${src.thumb}")`; else if (src.gradient) $('#loading').style.background = src.gradient;
  const avatar = S.myAvatar();
  const charLoad = preload(avatar.m).catch(e => console.warn('[Playerr] character load', e));
  // the room may need WebGL or WebGPU (World → "Players need"; Both unless the creator changed it)
  const need = graphicsNeed(src.def), gp = await graphicsProblem(need);
  if (gp) return graphicsFail(gp, src.back);
  let canvas = $('#view');
  const world = new World(canvas, src.def, { mode: 'play' });
  try { await world.init(progress); canvas = world.canvas; } catch (e) { return fail(Object.assign(new Error('This device couldn’t start the 3D world: ' + e.message), { status: e.status })); }
  if (need === 'webgpu' && !world.renderer.webgpu) return graphicsFail({ title: 'WebGPU didn’t start', text: 'This game only runs with WebGPU, but it couldn’t start on this device. Try restarting your browser or updating it.' }, src.back);
  progress(0.92, 'Waking up your character…');
  await charLoad;
  const audio = new Audio();
  const cam = new FollowCamera(world.camera, world.physics);
  const input = new Input(canvas, cam);
  if (isMobile()) new TouchControls(document.body, input, cam);
  const hud = makeHud();
  const player = new Player(world, avatar, { input, cam, audio, events: {
    touch: part => scripts.touched(part),
    died: reason => hud.died(reason),
    respawn: () => hud.health(100),
    health: h => hud.health(h),
  } });
  await player.character.ready;
  // my pet (Avatar Shop → Pets): follows me; P = a trick (everyone sees it)
  let petId = PETS[S.get('pet')] ? S.get('pet') : null;
  let myPet = petId ? new Pet(world.scene, petId, { physics: world.physics, terrain: world.terrain }) : null;
  // only a pet you actually own (or a free one) comes along
  if (petId && PETS[petId].price && !OFFLINE) ownedAvatars().then(o => { if (!o[petItem(petId)]) { myPet?.dispose(); myPet = null; petId = null; } }).catch(() => {});
  let petTricks = 0;
  const labels = new CSS2DRenderer({ element: $('#labels') });
  const sizeLabels = () => labels.setSize(innerWidth, innerHeight); sizeLabels(); addEventListener('resize', sizeLabels);

  // NPCs: created up front so the server channel can feed them
  let mpRef = null;
  const npcs = new Npcs(world, {
    isHost: () => (mpRef ? mpRef.isHost() : true),
    send: (id, st) => { if (mpRef) channelRef?.setState('_npc_' + id, st); },
    arrived: (id, ok, seq) => scripts.npcArrived(id, ok, seq),
  });
  let channelRef = null;
  // scripts (started once we know who's in the server)
  const weatherFx = new WeatherFX(world, { audio, cam });
  const scripts = new ScriptHost(world, { player, audio, wx: weatherFx, playerName: ME.profile.username, hud, log: (k, t, line) => { if (k === 'error') { console.warn('[Room script]', t, line ? 'line ' + line : ''); if (src.test) hud.notify('Script error' + (line ? ' (line ' + line + ')' : '') + ': ' + t); } } });

  // the room's screen UI (Studio → UI); scripts change it and hear about clicks
  const gui = new GuiLayer($('#gui'), world.def.gui, { onClick: name => scripts.guiClicked(name) });
  scripts.h.gui = gui;
  let tools = null;             // made once the server is joined (below)
  // pick a server, then multiplayer + chat in it
  let mp = null, chat = null, channel = null, sid = qs.get('server'), sk = src.key, meta = {}, caster = null;
  const shared = {}, bagStates = new Map(); let airportRef = null;
  if (!OFFLINE && !src.test) {
    const { Multiplayer } = await import('../engine/multiplayer.js');
    const { Chat } = await import('../engine/chat.js');
    const joining = () => { progress(0.95, 'Joining a server…'); $('#loadName').textContent = 'Joining a server…'; };
    progress(0.94, 'Finding a server…');
    if (sid) {
      const why = await joinProblem(serverKey(src.key, sid), src.maxPlayers).catch(() => null);
      if (why === 'full') { joining(); hud.later = 'That server was full, so you joined another one.'; sid = null; }
      else if (why) return fail(why);
    }
    const tried = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      if (!sid) sid = await pickServer(src.key, src.maxPlayers, { onSkip: joining, avoid: tried });
      sk = serverKey(src.key, sid);
      mp = new Multiplayer(world, sk, ME, {
        onJoin: (pid, n) => { hud.sys(`${n} joined`); scripts.playerJoined(n, pid); },
        onLeave: (pid, n) => hud.sys(`${n} left`),
        onChange: () => hud.board(),
        onKicked: () => kicked(),
      });
      try { await mp.start(avatar, src.maxPlayers); break; }
      catch (e) {
        mp = null;
        if (qs.get('server') && sid === qs.get('server') && !e.full) return fail(e.message);
        tried.push(sid); sid = null; joining();
        if (attempt === 3) return fail('Every server is full or has a game in progress. Try again in a minute.');
      }
    }
    meta = (await getServer(sk).catch(() => null)) || {};
    watchServer(sk, m => { meta = m; });
    if (S.get('chat')) chat = new Chat(sk, ME, m => {
      hud.chatLine(m.n, m.text, m.by === ME.pid, { ...m, sk });
      caster?.chatLine(m.n, m.text);
      if (m.by !== ME.pid) { mp.bubble(m.by, m.text); scripts.chatted(m.n, m.text); }
      else if (S.get('bubbles')) hud.myBubble(m.text);
    });
    channel = new ServerChannel(sk, (k, v) => {
      if (k.startsWith('_npc_')) return npcs.net(k.slice(5), v);         // NPC positions from the host
      if (k.startsWith('_ap_')) { bagStates.set(k, v); return airportRef?.net(k, v); }   // suitcases at the airport
      shared[k] = v; scripts.sharedChanged(k, v);
    }, (n, d, from) => {
      if (n === '_hit') return gotHit(d, from);                           // another player's tool hit someone
      scripts.eventReceived(n, d, from);
    });
    mpRef = mp; channelRef = channel;
    if (src.room) addVisit(src.room.id);
    if (!src.house && accessOf(src.room) === 'public') setPlaying({ id: src.room ? src.room.id : src.key, name: src.name, server: sid });
    addEventListener('pagehide', () => { caster?.stop(); mp.stop(); chat?.stop(); channel?.stop(); setPlaying(null); });
    watchInvites(inv => hud.invite(inv));
    // parties: the leader shares this game (and server) with the party; members get asked to follow
    partyPlaying(linkFor(src.room ? src.room.id : src.key, sid), src.name);
    followLeader();
  }
  // NPCs that scripts control (moved by the host, shown to everyone)
  scripts.h.npcs = npcs;
  // saved data for this game (on this device when testing / offline)
  const dataImpl = gameData(src.room ? src.room.id : src.key, ME, { local: OFFLINE || !!src.test });
  // game passes for this room (only player-made rooms have them)
  let passList = [];
  const sendPasses = bought => scripts.post({ t: 'passes', list: passList, bought });
  const loadPasses = async () => {
    if (!src.room || OFFLINE || src.test) return;
    const [all, mine] = await Promise.all([listPasses(src.room.id), myPassesIn(src.room.id)]);
    passList = all.filter(p => !p.removed).map(p => ({ id: p.id, name: p.name, icon: p.icon, price: p.price, perks: p.perks, owned: src.room.owner === ME.pid || mine.has(p.id) }));
  };
  const passReady = loadPasses().catch(e => console.warn('[Playerr] passes', e.message));
  scripts.h.data = async m => {
    if (m.op !== 'passPrompt') return dataImpl(m);
    await passReady;
    const p = passList.find(x => x.id === m.key || x.name === m.key);
    if (!p) throw new Error('There’s no game pass called “' + m.key + '”');
    if (p.owned) return true;
    input.enabled = false; if (input.locked) document.exitPointerLock();
    const ok = await buyPassFlow({ ...src.room }, { ...p }).finally(() => { input.enabled = true; });
    if (ok) { p.owned = true; sendPasses(p.id); }
    return ok;
  };
  scripts.h.setNames = on => { if (mp) mp.hideNames = !on; };
  // what scripts see of the server (one-player stand-in when testing / offline)
  const meInfo = { id: ME.pid || 'me', name: ME.profile.username };
  scripts.h.net = mp ? {
    me: meInfo, roster: pos => mp.roster(pos), isHost: () => mp.isHost(), sharedNow: () => shared,
    server: () => ({ id: sid, maxPlayers: src.maxPlayers, locked: !!meta.locked, access: meta.access || 'public' }),
    setState: (k, v) => channel.setState(k, v), emit: (n, d) => channel.emit(n, d),
    serverOp: (op, v) => {
      const patch = op === 'lock' ? { locked: true } : op === 'unlock' ? { locked: false } : op === 'reconnect' ? { reconnect: !!v }
        : op === 'access' ? (v === 'friends' ? { access: 'friends', friendsOf: ME.pid } : { access: v === 'invite' ? 'invite' : 'public' }) : null;
      if (patch) setMeta(sk, patch).catch(e => console.warn('[Room script] server', e.message));
    },
  } : {
    me: meInfo, roster: pos => [{ id: meInfo.id, name: meInfo.name, pos, me: true }], isHost: () => true, sharedNow: () => shared,
    server: () => ({ id: 'test', maxPlayers: src.maxPlayers, locked: !!meta.locked, access: 'public' }),
    setState: (k, v) => { shared[k] = v; }, emit: (n, d) => setTimeout(() => scripts.eventReceived(n, d, meInfo), 0),
    serverOp: op => { if (op === 'lock' || op === 'unlock') meta.locked = op === 'lock'; },
  };
  // tools: the hotbar (starter tools from Studio → UI, or given by the script)
  tools = new Tools({
    world, player, cam, hud, audio, npcs,
    roster: () => scripts.h.net.roster(scripts.myPos()),
    onUse: (t, hit) => scripts.toolUsed(t, hit, tools.list),
    hitPlayer: (id, dmg, t) => { if (tools.pvp) channel?.emit('_hit', { to: id, dmg, tool: t.name, icon: t.icon }); },
  });
  scripts.h.tools = tools;
  for (const t of world.def.tools || []) tools.give(t);
  function gotHit(d, from) {
    if (!d || d.to !== ME.pid || from?.id === ME.pid || !tools.pvp || player.dead) return;
    const dmg = Math.max(0, Math.min(100, Number(d.dmg) || 0));
    player.damage(dmg); cam.shake = Math.max(cam.shake, 0.25);
    if (player.dead) hud.sys(`${from?.name || 'Someone'} knocked you out with ${d.tool || 'a tool'}`);
    scripts.wasHit({ by: from?.name || '', byId: from?.id || '', tool: String(d.tool || ''), damage: dmg });
  }
  // spectating: watch other players (the 👁 button, or game.spectate() from the script)
  const spec = scripts.h.spectate = {
    target: null, allowed: true,
    others: () => (mp ? mp.players() : []),
    start(id) {
      const list = spec.others();
      if (!list.length) { hud.notify('There’s nobody else here to watch yet.'); return; }
      spec.target = (list.find(p => p.pid === id || p.name === id) || list[0]).pid; spec.paint();
    },
    stop() { spec.target = null; spec.paint(); },
    allow(v) { spec.allowed = v !== false; if (!spec.allowed) spec.stop(); spec.paint(); },
    next(d) { const list = spec.others(); if (!list.length) return spec.stop(); let i = list.findIndex(p => p.pid === spec.target); spec.target = list[(i + d + list.length) % list.length].pid; spec.paint(); },
    paint() {
      const who = spec.others().find(p => p.pid === spec.target);
      $('#specBar').classList.toggle('hide', !who); if (who) $('#specName').textContent = who.name;
      $('#specBtn').classList.toggle('hide', !spec.allowed || !spec.others().length);
      $('#specBtn').classList.toggle('on', !!who);
    },
  };
  $('#specBtn').onclick = () => (spec.target ? spec.stop() : spec.start());
  $('#specPrev').onclick = () => spec.next(-1); $('#specNext').onclick = () => spec.next(1); $('#specStop').onclick = () => spec.stop();
  hud.onBoard = () => spec.paint();
  // emotes I own (the free ones, plus any bought in the Shop)
  hud.ownedEmotes = new Set();
  if (!OFFLINE) ownedAvatars().then(o => { hud.ownedEmotes = new Set(Object.keys(o)); }).catch(() => {});
  hud.emoted = id => scripts.emoted(id);
  scripts.start(src.def.script);
  passReady.then(() => sendPasses());
  // removed by the room / server owner: leave immediately
  let gone = false;
  const leaveNow = () => {
    if (gone) return false; gone = true;
    caster?.stop();
    mp?.stop(); chat?.stop(); channel?.stop(); scripts.stop(); setPlaying(null); input.enabled = false;
    if (input.locked) document.exitPointerLock();
    return true;
  };
  const kicked = () => {
    if (!leaveNow()) return;
    document.body.append(el('div', { class: 'loading', style: { zIndex: 99 }, html: `<div class="load-card"><div class="gate-icon">🚫</div><h1>You were removed</h1><p>You were removed from this server.</p><a class="btn primary" href="${src.back || '/index.html'}">Back</a></div>` }));
  };
  onBanned(() => leaveNow());                    // banned by a moderator: leave the server at once (the ban screen covers the page)
  // drivable cars (worlds that have them)
  const cars = new Vehicles(world, { audio, cam, input, player, me: ME, hud, net: !OFFLINE && !src.test && (world.def.cars?.length || [...world.parts.values()].some(e => e.data.car)) ? new VehicleNet(sk, ME) : null });
  await cars.init().catch(e => console.warn('[Playerr] cars', e));
  // helicopters and yachts
  const crafts = new Crafts(world, { audio, cam, input, player, me: { pid: ME.pid || 'me', name: ME.profile?.username || 'You' }, hud, net: !OFFLINE && !src.test ? new CraftNet(sk, ME, fb) : null, onEvent: (n, d) => {
    if (n === 'fly') { daily.add('m_fly', d.m); daily.add('h_fly', d.m); daily.best('h_high', d.alt); } else if (n === 'sail') { daily.add('m_sail', d.m); daily.add('h_sail', d.m); }
    else if (n === 'landed' && d.kind === 'plane') hud.notify(d.ditched ? 'You landed on the water! Get everybody out with O.' : d.v < 1.3 ? `Butter! (${d.v.toFixed(1)} m/s)` : d.v < 2.6 ? `Good landing (${d.v.toFixed(1)} m/s)` : `Hard landing (${d.v.toFixed(1)} m/s)`, 4);
    else if (n === 'landed') { if (d.v && d.v < 2.2 && d.far > 60 && d.health > 0.5) daily.add('h_land'); if (d.v > 0.2) hud.notify(d.v < 1.2 ? `Perfect landing! (${d.v.toFixed(1)} m/s)` : d.v < 2.8 ? `Good landing (${d.v.toFixed(1)} m/s)` : `Rough landing (${d.v.toFixed(1)} m/s)`, 3); } else if (n === 'ride' || n === 'drive') daily.once('e_sit', n + d.kind);
  } });
  await crafts.init().catch(e => console.warn('[Playerr] crafts', e));
  // the airport world: terminal, gates, security, suitcases (engine/airport.js)
  let airport = null;
  if (world.def.airport) try {
    progress(0.97, 'Opening the airport…'); airport = airportRef = await new Airport(world, { player, cam, input, audio, hud, crafts, tools, fx: crafts.fx, me: { pid: ME.pid || 'me' }, channel: () => channel }).build();
    for (const [k, v] of bagStates) airport.net(k, v);
  } catch (e) { console.warn('[Playerr] airport', e); }
  // a player's house: furniture, decorating (owner), sitting and sleeping
  let house = null, party = null;
  if (src.house) {
    const H = src.house, path = 'houses/' + H.pid;
    house = new House({ world, player, cam, input, hud, audio, me: ME, owner: H.pid, mine: H.mine, design: H.design, env: H.env, fx: crafts.fx, onEvent: (n, d) => { if (n === 'placed') daily.add('m_home'); if (n === 'sit') daily.once('e_sit', d.id); },
      save: async json => { H.data.d = json; if (OFFLINE) localStorage.setItem('playerr.house', json); else await fb.update(fb.r(path), { d: json, n: ME.profile.username, access: H.data.access || 'friends', t: Date.now() }); } });
    house.load(H.data.d).catch(e => console.warn('[Playerr] house', e));
    if (!OFFLINE && !H.mine) fb.onValue(fb.r(path + '/d'), s => { const v = s.val(), kind = j => { try { const q = JSON.parse(j); return (q.design || 'villa') + (q.env || 'coast'); } catch { return 'villacoast'; } }; if (!v || v === H.data.d) return;
        if (kind(v) !== kind(H.data.d)) { hud.notify('They’re moving! Taking you along…', 3); return setTimeout(() => location.reload(), 1500); }      // another house or other surroundings
        H.data.d = v; house.load(v); }, () => {});
    if (H.mine) {
      const b = $('#decoBtn'); b.classList.remove('hide'); b.onclick = () => house.toggle(); const hb = $('#homeBtn'); hb.classList.remove('hide'); hb.onclick = () => house.homes(); addEventListener('pagehide', () => { if (house.saveT) house.flush(); });
      const a = $('#doorBtn'), hid = 'h_' + H.pid, houseUrl = k => `${location.origin}/play.html?house=${H.pid}${k ? '&k=' + k : ''}`; a.classList.remove('hide');
      if (H.data.access === 'link') linkKey(hid).then(keepKey).catch(() => {});
      a.onclick = async () => {
        if (OFFLINE) return hud.notify('Sign in to have visitors.');
        if (input.locked) document.exitPointerLock(); input.enabled = false; const next = await askAccess({ title: '🚪 Who can visit?', now: H.data.access || 'friends', id: hid, url: houseUrl }); input.enabled = true; if (!next) return;
        try { await fb.update(fb.r(path), { access: next, n: ME.profile.username, t: Date.now() }); H.data.access = next; party.list().catch(() => {}); party.paint(); if (next === 'link') linkKey(hid).then(keepKey).catch(() => {}); hud.notify('Saved. Your house is open to ' + { public: 'everyone', link: 'anyone with the link', friends: 'your friends', private: 'nobody but you' }[next], 3); } catch (e) { toast(e.message, { kind: 'bad' }); }
      };
      setTimeout(() => hud.notify(isMobile() ? 'Tap 🛋️ to decorate your house' : 'Press B to decorate your house', 5), 2500);
    }
  }
  world.renderer.onFallback = () => hud.notify('Shader effects didn’t work on this device, so they’ve been turned off. You can turn them back on in Settings → Graphics.', 8);
  if (house) party = new HouseParty({ world, player, cam, input, house, crafts, cars, audio, fx: crafts.fx, me: ME, pid: src.house.pid, mine: src.house.mine, owner: src.house.data?.n || 'The owner', design: src.house.design, fb: OFFLINE ? null : fb, btn: $('#partyBtn'),
    hud: { notify: (t, s) => hud.notify(t, s), root: () => $('#hud') }, mp: () => mp, sid: () => sid, access: () => src.house.data.access || 'friends' });
  hud.bind({ world, player, mp, chat, src, input, audio, scripts, cars, crafts, house, sk: () => sk, sid: () => sid, meta: () => meta, get caster() { return caster; } });
  // 🔴 Go live: stream this game (not from Studio tests, private rooms or private servers)
  if (mp) {
    caster = new StreamCaster({ world, player, mp, tools, me: ME, src, sk, sid, cars, crafts, avatar, pet: () => (petId ? { pt: petId, pk: petTricks } : {}) });
    const liveBtn = $('#liveBtn'), badge = $('#liveBadge');
    liveBtn.classList.remove('hide');
    const paint = n => { badge.classList.toggle('hide', !caster.live); liveBtn.classList.toggle('on', caster.live); liveBtn.title = caster.live ? 'Stop streaming' : 'Go live'; badge.innerHTML = `<span class="live-dot"></span>LIVE · 👁 ${n ?? caster.viewers}`; };
    caster.onViewers = n => paint(n);
    liveBtn.onclick = async () => {
      if (caster.live) { await caster.stop(); paint(); hud.notify('Stream ended'); return; }
      const why = streamBlocked(src, meta); if (why) return hud.notify(why, 4);
      input.enabled = false; if (input.locked) document.exitPointerLock();
      const body = el('div', { html: `<p class="dim small" style="margin-top:0">Anyone on Playerr can watch what you see, live. Chat in this server shows on the stream too.</p><input class="input" id="stTitle" maxlength="60" value="${esc(src.name)}" placeholder="Stream title">` });
      const ok = await modal({ title: '🔴 Go live', body, actions: [{ label: 'Cancel', value: false }, { label: 'Go live', primary: true, value: true, onClick: () => ({ title: body.querySelector('#stTitle').value.trim() }) }] });
      input.enabled = true;
      if (!ok) return;
      try { await caster.start(ok.title || src.name); paint(0); hud.notify('You’re live! 🔴 Others can watch from the home page.', 4); }
      catch (e) { hud.notify('Couldn’t go live: ' + (/permission/i.test(e.message) ? 'streaming isn’t allowed here.' : e.message), 5); }
    };
  }
  if (hud.later) setTimeout(() => hud.notify(hud.later, 5), 1500);
  // Playerr pays 🪙 5 for every 2 minutes in a game (not when testing)
  if (!OFFLINE && !src.test) {
    watchWallet(() => {});
    setInterval(async () => { if (document.hidden) return; try { if (await earnForPlaying()) hud.notify('🪙 +5 for playing', 3); } catch (e) { console.warn('[Playerr] coins', e.message); } }, EARN_EVERY);
  }
  // daily tasks (📋): they count by themselves while you play
  daily.startDaily((t, s) => hud.notify(t, s)); $('#taskBtn').onclick = () => { input.enabled = false; if (input.locked) document.exitPointerLock(); modal({ title: '📋 Daily tasks', body: daily.dailyList(), actions: [{ label: 'Close' }] }).finally?.(() => { input.enabled = true; }); };
  if (!src.test) daily.once('e_worlds', src.key);
  const lastP = player.body.pos.clone(); let dayT = 0, wasJump = false, chatted = 0;
  const dailyTick = dt => {
    const b = player.body, d = Math.hypot(b.pos.x - lastP.x, b.pos.z - lastP.z); lastP.copy(b.pos); const car = cars.mine?.seat === 'driver' && cars.mine.car;
    if (d < 4 && !src.test) { if (car) { const m = Math.abs(car.speed) * dt; daily.add('m_drive', m); daily.add('h_drive', m); daily.best('m_fast', Math.abs(car.speed) * 3.6); } else if (!player.inCar && !crafts.deck) { if (b.swimming) daily.add('e_swim', d); else if (b.grounded) daily.add('e_walk', d); } }
    if (player.jumpHeld && !wasJump && !b.grounded) daily.add('e_jump'); wasJump = player.jumpHeld;
    if ((dayT += dt) > 5) { if (!document.hidden && !src.test) { daily.add('m_play', dayT); daily.add('h_play', dayT); if (mp?.remotes.size) daily.add('m_friends', dayT); } dayT = 0; }
  };
  hud.emotedDaily = () => daily.add('e_emote'); if (chat) { const send = chat.send.bind(chat); chat.send = async t => { const r = await send(t); daily.add('e_chat'); return r; }; }
  // remember it for Home → Continue playing
  if (!src.test && !src.house) try {
    const key = src.room ? src.room.id : src.key, list = JSON.parse(localStorage.getItem('playerr.recent') || '[]').filter(g => g.key !== key);
    list.unshift({ key, name: src.name, at: Date.now() }); localStorage.setItem('playerr.recent', JSON.stringify(list.slice(0, 12)));
  } catch {}
  if (OFFLINE) window.__plr = { world, player, cam, input, cars, crafts, house, party, airport, daily, npcs, scripts, tools, gui, spec: scripts.h.spectate };   // local testing only

  // done loading
  $('#loading').classList.add('out'); $('#hud').classList.remove('hide');
  setTimeout(() => $('#loading').remove(), 800);
  canvas.focus();
  if (S.get('vignette')) $('#vignette').classList.remove('hide');
  if (S.get('grain')) $('#grain').classList.remove('hide');
  hud.sys(isMobile() ? 'Drag to look around. Use the stick to move.' : 'WASD to move · Space to jump · Shift to run · drag to look · / to chat · G to emote · Esc for the menu');

  // ambience
  const amb = () => {
    const p = player.body.pos, w = world.water;
    audio.setAmbience({ wind: Math.min(1, Math.max(0, (p.y - (w?.level || 0)) / 120)) * 0.6 + 0.2, water: w ? Math.max(0, 1 - Math.abs(p.y - w.level) / 30) * (world.terrain ? Math.max(0.2, 1 - Math.max(0, world.terrain.heightAt(p.x, p.z) - w.level) / 25) : 1) : 0, rain: world.def.env.weather === 'rain' });
  };
  setInterval(amb, 1500); amb();

  // main loop
  const clock = new THREE.Clock();
  let acc = 0, frames = 0, fpsT = 0;
  const cap = world.q.maxFps;
  const failed = new Set();
  const safe = (name, fn) => { try { fn(); } catch (e) { if (!failed.has(name)) { failed.add(name); console.error('[Playerr] ' + name + ' failed:', e); } } };
  // E (or the phone button): whatever is closest — a seat, a bed, a helicopter, a car
  const act = () => { if (airport && !crafts.mine && !cars.mine && !player.cabin && airport.act()) return; if (house?.sit || (!crafts.mine && !cars.mine && house?.near())) return house.use(); if (cars.mine) return cars.toggleSeat(); if (crafts.toggle()) return; cars.toggleSeat(); };
  hud.act = act;
  function loop() {
    requestAnimationFrame(loop);
    const raw = clock.getDelta();
    if (cap) { acc += raw; if (acc < 1 / cap - 0.002) return; }
    const dt = Math.min(0.05, cap ? acc : raw); acc = 0;
    for (const k of input.consume()) {
      scripts.key(k);
      if (house?.key(k)) continue;
      if (crafts.mine && k !== 'KeyE') { crafts.key(k); if ((k !== 'KeyG' || (crafts.mine.craft.kind === 'plane' && crafts.mine.seat.drive)) && !/^Digit/.test(k)) continue; }
      if (spec.target && (k === 'ArrowLeft' || k === 'ArrowRight')) { spec.next(k === 'ArrowLeft' ? -1 : 1); continue; }
      if (k === 'KeyX' && airport && !player.cabin && airport.eat()) continue;
      tools.key(k);
      if (k === 'KeyG') hud.emoteWheel();
      if (k === 'KeyP' && myPet) { myPet.trick(); petTricks++; }
      if (k === 'KeyE') act();
      if (k === 'KeyR' && cars.mine?.car.fuel <= 0) cars.tow();
    }
    // each step is guarded: one failing part must never stop the world from being drawn
    const watching = spec.target ? mp?.remotes.get(spec.target) : null;
    if (spec.target && !watching) spec.next(1);                     // they left: watch someone else
    safe('player', () => { if (watching) player.character.animate(dt, 0, true); else if (!player.inCar) player.update(dt); });
    safe('tools', () => { if (input.takeClick() && !watching) { if (house?.mode) house.click(); else if (!player.inCar) tools.use(); } tools.update(dt); });
    safe('cars', () => cars.update(dt));
    safe('crafts', () => crafts.update(dt));
    safe('house', () => house?.update(dt));
    safe('airport', () => airport?.update(dt));
    safe('party', () => party?.update(dt));
    safe('daily', () => dailyTick(dt));
    safe('camera', () => { if (watching) cam.update(dt, watching.pos, 1.6); else if (crafts.camera(dt)) return; else if (house?.sit || airport?.sit) cam.update(dt, (house?.sit || airport.sit).at, 0.7); else if (cars.mine) cam.update(dt, cars.mine.car.pos, 1.35); else cam.update(dt, player.body.pos, player.body.height * 0.9); });
    safe('hud', () => hud.car(cars.status(), !cars.mine && (house?.sit ? { btn: '🧍 Stand up', hint: isMobile() ? '' : 'Press E to stand up' } : crafts.mine ? crafts.status() : house?.mode ? { hint: '', none: true } : (n => n && { btn: n.icon, hint: isMobile() ? '' : 'Press E to ' + n.text })(house?.near()) || (!player.cabin && airport?.status()) || crafts.status())));
    safe('scripts', () => scripts.update());
    safe('npcs', () => npcs.update(dt));
    safe('joints', () => world.joints?.update(dt, player));
    safe('world', () => world.update(dt, player.body.pos));
    safe('weather', () => weatherFx.update(dt));
    safe('pet', () => myPet?.update(dt, { pos: player.body.pos, yaw: player.yaw, speed: Math.hypot(player.body.vel.x, player.body.vel.z), emote: player.character.emoting, hidden: player.inCar || !!player.cabin || !player.character.root.visible }));
    safe('multiplayer', () => { mp?.update(dt); mp?.send({ ...player.netState(), ...tools.netState(), ...crafts.netState(), ...(house?.netState() || {}), ...(airport?.netState() || {}), pt: petId || null, pk: petTricks }); });
    safe('seats', () => { cars.poseRemotes(mp); crafts.poseRemotes(mp, dt); house?.poseRemotes(mp); airport?.poseRemotes(mp); });
    safe('stream', () => caster?.tick());
    world.render(dt);
    labels.render(world.scene, world.camera);
    frames++; fpsT += raw;
    if (fpsT > 0.5) { hud.fps(Math.round(frames / fpsT), world); frames = 0; fpsT = 0; }
  }
  loop();
}

// Watching someone's stream: load the same world and replay what they see (no player of my own, no scripts)
async function watchStream(id) {
  const st = await val(`streams/${id}`).catch(() => null);
  if (!st || Date.now() - (st.t || 0) > 20000) return fail(Object.assign(new Error('This stream has ended.'), { back: '/index.html' }));
  let def, name = st.room || 'a game', back = '/index.html';
  if (String(st.rk).startsWith('w_')) { const w = premade(st.rk.slice(2)); if (!w) return fail('That world doesn’t exist.'); def = w.build(); name = w.name; }
  else {
    const room = await getRoom(st.rk).catch(() => null);
    if (!room || room.public === false || room.modHidden || room.hidden) return fail('This stream is from a private room, so it can’t be watched.');
    def = await getRoomData(st.rk); name = room.name; back = '/room.html?id=' + st.rk;
    if (!def) return fail('This room has nothing in it.');
  }
  const srv = await getServer(st.sk).catch(() => null);
  if (srv?.private) return fail('This stream is from a private server, so it can’t be watched.');
  document.title = '🔴 ' + st.n + ' · ' + name;
  $('#loadName').textContent = '🔴 ' + st.n + ' is live'; $('#loadDesc').textContent = st.title || name;
  const world = new World($('#view'), def, { mode: 'play' });
  try { await world.init(progress); } catch (e) { return fail('This device couldn’t start the 3D world: ' + e.message); }
  const { Multiplayer } = await import('../engine/multiplayer.js');
  const mp = new Multiplayer(world, null, { pid: '__viewer', profile: { username: '' } });
  const cars = new Vehicles(world, {}); await cars.init().catch(() => {});
  const crafts = new Crafts(world, {}); await crafts.init().catch(() => {});
  const airport = world.def.airport ? await new Airport(world, { crafts }).build().catch(() => null) : null;
  const labels = new CSS2DRenderer({ element: $('#labels') });
  const sizeLabels = () => labels.setSize(innerWidth, innerHeight); sizeLabels(); addEventListener('resize', sizeLabels);
  const resize = () => { world.camera.aspect = innerWidth / innerHeight; world.camera.updateProjectionMatrix(); }; addEventListener('resize', resize); resize();
  const bar = el('div', { class: 'watch-bar', html: `<div class="watch-who"><span class="live-pill"><span class="live-dot"></span>LIVE</span><b>${esc(st.n)}</b><span class="dim">${esc(st.title || name)}</span><span id="wViewers" class="dim">👁 1</span></div>
    <div class="row" style="gap:.4rem">${srv && !srv.locked ? `<a class="btn sm primary" href="${linkFor(st.rk, st.sid)}">Join game</a>` : ''}<a class="btn sm ghost" href="${back}">Leave</a></div>` });
  const chatBox = el('div', { class: 'watch-chat' });
  const waiting = el('div', { class: 'watch-wait', html: '<div class="ai-spin"></div> Connecting to the stream…' });
  document.body.append(bar, chatBox, waiting);
  const viewer = new StreamViewer({
    id, world, mp, cars, crafts, me: ME,
    onChat: (n, text) => { const l = el('div', { class: 'wc-line', html: `<b>${esc(n)}</b> ${esc(text)}` }); chatBox.append(l); while (chatBox.children.length > 8) chatBox.firstChild.remove(); setTimeout(() => l.classList.add('old'), 12000); },
    onViewers: n => { const v = $('#wViewers'); if (v) v.textContent = '👁 ' + n; },
    onEnd: () => { viewer.stop(); document.body.append(el('div', { class: 'loading', style: { zIndex: 99 }, html: `<div class="load-card"><div class="gate-icon">📺</div><h1>The stream ended</h1><p>${esc(st.n)} stopped streaming.</p><a class="btn primary" href="${back}">Back</a></div>` })); },
  });
  viewer.start();
  addEventListener('pagehide', () => viewer.stop());
  $('#loading').classList.add('out'); setTimeout(() => $('#loading').remove(), 800);
  const clock = new THREE.Clock();
  const focus = new THREE.Vector3();
  (function loop() {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, clock.getDelta());
    try {
      if (viewer.update(dt)) waiting.classList.add('hide');
      world.joints?.update(dt, null); airport?.update(dt);
      mp.update(dt);
      world.camera.getWorldDirection(focus).multiplyScalar(6).add(world.camera.position);
      world.update(dt, focus);
    } catch (e) { console.warn('[Playerr] watching', e); }
    world.render(dt); labels.render(world.scene, world.camera);
  })();
}

// "Something's not right here" (js/game-error.js): the error and what it means
function graphicsFail({ title, text }, back) {
  console.warn('[Playerr] can’t join:', title);
  const l = $('#loading');
  l.innerHTML = `<div class="load-card"><div class="gate-icon">🖥️</div><h1>${esc(title)}</h1><p>${esc(text)}</p><div class="row" style="gap:.5rem;justify-content:center"><a class="btn primary" href="/settings.html#graphics">Open Graphics settings</a><a class="btn ghost" href="${esc(back || '/index.html')}">Back</a></div></div>`;
}
function fail(err) {
  const e = typeof err === 'string' ? { message: err } : err || {};
  const message = e.message || String(err);
  console.error('[Playerr] game failed to start:', err);
  if (window.PLAYERR_FAIL) return window.PLAYERR_FAIL({ code: e.status || e.code && /^\d{3}$/.test(e.code) && Number(e.code) || undefined, message,
    description: e.status || /\b(4\d\d|5\d\d)\b|network|fetch/i.test(message) ? undefined : message, back: e.back });
  const l = $('#loading');
  l.innerHTML = `<div class="load-card"><div class="gate-icon">😕</div><h1>Something’s not right here</h1><p>${esc(message)}</p><a class="btn primary" href="/index.html">Back to Home</a></div>`;
}

/* ---------------- HUD ---------------- */
function makeHud() {
  const log = $('#chatLog'), notices = $('#notices'), stats = new Map();
  let ctx = null;
  const line = (html, cls = '') => { const d = el('div', { class: 'cm ' + cls, html }); log.append(d); while (log.children.length > 60) log.firstChild.remove(); log.scrollTop = log.scrollHeight; setTimeout(() => d.style.opacity = '0.55', 20000); return d; };
  const hud = {
    sys: t => line(esc(t), 'sys'),
    chat: t => line(esc(t), 'sys'),
    chatLine: (n, t, me, m) => {
      const d = line(`<b>${esc(n)}:</b> ${esc(t)}`, me ? 'me' : '');
      if (!me && m?.by) { d.classList.add('reportable'); d.title = 'Click to report this message'; d.onclick = () => reportDialog({ type: 'chat', target: m.by, targetName: n, context: t, room: m.sk, chatPath: `chat/${m.sk}/${m.id}` }); }
    },
    myBubble: t => {},
    notify(text, s = 3) { const n = el('div', { class: 'notice', text }); notices.append(n); setTimeout(() => n.remove(), s * 1000); },
    big(text, s = 3) { const b = el('div', { class: 'bigtext', text }); $('#hud').append(b); setTimeout(() => b.remove(), s * 1000); },
    stat(name, value) { stats.set(name, value); hud.board(); },
    // someone invited me to a game: join or decline
    invite(inv) {
      toast(`${inv.n || 'Someone'} invited you to ${inv.title}${inv.server ? ' (' + inv.server + ')' : ''}`, { ms: 30000, actions: [
        { label: 'Decline', onClick: () => dismissInvite(inv.id) },
        { label: 'Join', primary: true, onClick: async () => { await dismissInvite(inv.id); location.href = inv.link; } },
      ] });
    },
    health(h) { $('#health i').style.width = h + '%'; },
    died(reason) { const d = el('div', { class: 'died', text: reason || 'You died' }); $('#hud').append(d); hud.health(0); setTimeout(() => d.remove(), 2100); },
    fps(f, world) {
      const e = $('#fps'); e.classList.toggle('hide', !S.get('showFps'));
      e.textContent = `${f} FPS · ${world.q.preset}${world.renderer.scale < 1 ? ' · ' + Math.round(world.renderer.scale * 100) + '%' : ''}`;
    },
    board() {
      const b = $('#board'), cols = [...stats.keys()];
      const rows = [{ name: ME.profile.username, me: true }, ...(ctx?.mp?.players() || [])];
      b.style.setProperty('--cols', cols.length);
      hud.onBoard?.();
      b.innerHTML = `<div class="board-head"><span>Players · ${rows.length}</span>${cols.map(c => `<span>${esc(c)}</span>`).join('')}</div>` +
        rows.slice(0, 12).map(r => `<div class="board-row ${r.me ? 'me' : ''}"><span>${esc(r.name)}</span>${cols.map(c => `<span>${r.me ? esc(stats.get(c)) : '–'}</span>`).join('')}</div>`).join('');
    },
    // car speedometer + fuel gauge, and "press E" hints
    car(st, alt) {
      const panel = $('#carPanel'), hint = $('#carHint'), mob = isMobile();
      if (!panel || !hint) return;
      panel.classList.toggle('hide', !st.inCar || st.seat !== 'driver');
      if (st.inCar && st.seat === 'driver') {
        $('#carSpeed').textContent = Math.round(st.speed);
        const f = Math.round(st.fuel * 100), bar = $('#fuelBar');
        bar.style.width = f + '%'; bar.className = f < 15 ? 'low' : f < 35 ? 'mid' : '';
        $('#fuelPct').textContent = f + '%';
        const h = Math.round((st.health ?? 1) * 100), hb = $('#hpBar');
        if (hb) { hb.style.width = h + '%'; hb.className = h < 25 ? 'low' : h < 55 ? 'mid' : ''; $('#hpPct').textContent = h + '%'; }
      }
      let text = '';
      if (st.inCar) {
        if (st.sinking) text = mob ? 'Your car is sinking! Tap Get out!' : 'Your car is sinking! Press E to get out!';
        else if (st.empty) text = mob ? 'Out of gas! Tap Tow, or get out and walk to a gas station.' : 'Out of gas! Press R for a tow to the nearest gas station, or E to get out.';
        else if (st.refueling) text = st.dented ? 'Filling up and repairing… ⛽🔧' : 'Filling up… ⛽';
        else if (st.nearPump && (st.fuel < 0.999 || st.dented)) text = (mob ? 'Hold ⛽ to ' : 'Hold F to ') + (st.dented ? (st.fuel < 0.999 ? 'fill up & repair' : 'repair') : 'fill up');
      } else if (st.near && st.sunk) text = 'This car sank. It’ll be back soon.';
      else if (st.near) text = st.seatFree ? (mob ? '' : `Press E to ${st.seatFree === 'driver' ? 'drive' : 'ride along'}`) : 'This car is full';
      hint.textContent = text; hint.classList.toggle('hide', !text);
      $('#carBtn').classList.toggle('hide', !(st.inCar || (st.near && st.seatFree)));
      $('#carBtn').textContent = st.inCar ? '🚪 Get out' : st.seatFree === 'passenger' ? '🚗 Ride' : '🚗 Drive';
      $('#fuelBtn').classList.toggle('hide', !(mob && st.inCar && st.seat === 'driver' && st.nearPump && (st.fuel < 0.999 || st.dented)));
      $('#towBtn').classList.toggle('hide', !(st.inCar && st.empty));
      // a helicopter, yacht, sofa or bed is closer than any car
      if (alt) { hint.textContent = alt.hint || ''; hint.classList.toggle('hide', !alt.hint); $('#carBtn').classList.toggle('hide', !alt.btn); if (alt.btn) $('#carBtn').textContent = alt.btn; }
    },
    // Emote wheel: G (or the 💃 button) opens it; click an emote or press 1–5. Moving cancels the emote.
    emoteWheel() {
      const old = document.querySelector('.emote-wheel'); if (old) { old.remove(); return; }
      const ch = ctx.player.character, w = el('div', { class: 'emote-wheel', role: 'menu', 'aria-label': 'Emotes' });
      const close = () => { w.remove(); removeEventListener('keydown', onKey, true); };
      const pick = async e => {
        close();
        if (ch.emoting === e.id) { ch.stopEmote(); return; }
        if (!(await ch.emote(e.id))) hud.notify('Couldn’t load that emote — try again.');
        else { hud.emoted?.(e.id); hud.emotedDaily?.(); }
      };
      // the free emotes, plus paid ones bought in the Shop
      const list = EMOTES.filter(e => !e.price || hud.ownedEmotes?.has(emoteItem(e.id)));
      const many = list.length > 6, R = many ? 122 : 92;
      w.classList.toggle('many', many);
      list.forEach((e, i) => {
        const a = (i / list.length) * Math.PI * 2 - Math.PI / 2;
        const b = el('button', { class: 'emote-btn' + (ch.emoting === e.id ? ' on' : ''), role: 'menuitem', style: { left: `calc(50% + ${Math.cos(a) * R}px)`, top: `calc(50% + ${Math.sin(a) * R}px)` } },
          el('span', { class: 'ei', text: e.icon }), el('span', { class: 'el', text: e.label }), i < 9 ? el('kbd', { text: String(i + 1) }) : '');
        b.onclick = () => pick(e);
        w.append(b);
      });
      w.append(el('div', { class: 'emote-mid', text: ch.emoting ? 'Tap to stop' : 'Emotes' }));
      if (list.length < EMOTES.length && !OFFLINE) { const more = el('a', { class: 'emote-more', href: '/shop.html#emotes', target: '_blank' }, '🛒 More emotes'); w.append(more); }
      w.querySelector('.emote-mid').onclick = () => { ch.stopEmote(); close(); };
      const onKey = ev => {
        const n = Number(ev.key);
        if (n >= 1 && n <= Math.min(9, list.length)) { ev.preventDefault(); ev.stopImmediatePropagation(); pick(list[n - 1]); }
        else if (ev.key === 'Escape' || ev.code === 'KeyG') { ev.preventDefault(); ev.stopImmediatePropagation(); close(); }
      };
      addEventListener('keydown', onKey, true);
      setTimeout(() => document.addEventListener('pointerdown', ev => { if (!w.contains(ev.target)) close(); }, { once: true }), 0);
      $('#hud').append(w);
    },
    bind(c) {
      ctx = c; hud.board();
      const form = $('#chatForm'), input = $('#chatIn');
      const openChat = () => { if (!c.chat) return hud.notify(OFFLINE || c.src.test ? 'Chat is off while testing.' : 'Chat is turned off in Settings.'); form.classList.remove('hide'); input.focus(); c.input.enabled = false; };
      const closeChat = () => { form.classList.add('hide'); input.blur(); c.input.enabled = true; $('#view').focus(); };
      $('#chatBtn').onclick = () => (form.classList.contains('hide') ? openChat() : closeChat());
      form.onsubmit = e => { e.preventDefault(); const t = input.value.trim(); input.value = ''; if (t) c.chat?.send(t).catch(err => hud.notify('Couldn’t send: ' + err.message)); closeChat(); };
      input.onkeydown = e => { if (e.key === 'Escape') closeChat(); };
      addEventListener('keydown', e => {
        if (document.activeElement === input || document.querySelector('.gmenu-back') || document.querySelector('.modal-back')) return;
        if (e.key === '/' || e.key === 'Enter') { e.preventDefault(); openChat(); }
        if (e.key === 'Escape' && c.house?.escape()) { e.preventDefault(); return; }
        if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); openMenu(c); }
      });
      $('#menuBtn').onclick = () => openMenu(c);
      $('#emoteBtn').onclick = () => hud.emoteWheel();
      $('#carBtn').onclick = () => hud.act();
      $('#towBtn').onclick = () => c.cars.tow();
      const fuelDown = v => { if (v) c.input.keys.add('KeyF'); else c.input.keys.delete('KeyF'); };
      $('#fuelBtn').onpointerdown = () => fuelDown(true); $('#fuelBtn').onpointerup = $('#fuelBtn').onpointerleave = () => fuelDown(false);
      $('#crosshair').classList.toggle('enabled', S.get('crosshair'));
    },
  };
  return hud;
}

/* ---------------- In-game menu ---------------- */
async function openMenu(c) {
  if (document.querySelector('.gmenu-back')) return;
  c.input.enabled = false; if (c.input.locked) document.exitPointerLock();
  const back = el('div', { class: 'gmenu-back' });
  const box = el('div', { class: 'gmenu', role: 'dialog', 'aria-label': 'Game menu' });
  box.innerHTML = `<div class="gtabs"><button data-t="players" class="on">Players</button><button data-t="settings">Settings</button><button data-t="help">Help</button></div><div class="gbody" id="gbody"></div>
    <div class="gfoot"><button class="btn ghost" id="gReset">Reset character</button><div class="row"><button class="btn ghost" id="gResume">Resume</button><button class="btn danger" id="gLeave">Leave</button></div></div>`;
  back.append(box); document.body.append(back);
  const close = () => { back.remove(); c.input.enabled = true; $('#view').focus(); };
  back.onclick = e => { if (e.target === back) close(); };
  const onKey = e => { if (e.key === 'Escape') { close(); removeEventListener('keydown', onKey); } };
  addEventListener('keydown', onKey);
  box.querySelector('#gResume').onclick = close;
  box.querySelector('#gReset').onclick = () => { close(); c.player.kill('Resetting…'); };
  box.querySelector('#gLeave').onclick = async () => { await c.caster?.stop(); await c.mp?.stop(); c.chat?.stop(); setPlaying(null); location.href = c.src.back || '/studio.html'; };
  const body = box.querySelector('#gbody');
  const tabs = { players: () => playersTab(body, c), settings: () => settingsTab(body, c), help: () => helpTab(body) };
  box.querySelectorAll('.gtabs button').forEach(b => b.onclick = () => { box.querySelectorAll('.gtabs button').forEach(x => x.classList.toggle('on', x === b)); tabs[b.dataset.t](); });
  tabs.players();
}
async function playersTab(body, c) {
  const list = [{ pid: ME.pid, name: ME.profile.username, me: true }, ...(c.mp?.players() || [])];
  const meta = c.meta?.() || {}, sk = c.sk?.();
  const canKick = !OFFLINE && c.mp && (c.src.room?.owner === ME.pid || meta.owner === ME.pid || isAdmin());
  body.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:.6rem"><span class="dim small">${list.length} in this server${meta.private ? ' · 🔒 ' + esc(meta.name || 'Private room') : ''}${meta.locked ? ' · game in progress (locked)' : ''}</span>${c.mp ? '<button class="btn sm ghost" id="invBtn">Invite friends</button>' : ''}</div>`;
  body.querySelector('#invBtn')?.addEventListener('click', () => inviteFriends(c));
  for (const p of list) {
    const row = el('div', { class: 'prow' });
    row.innerHTML = `<span class="pfp" style="background:${avatarColor(p.pid)}">${esc(initials(p.name))}</span><div class="grow"><b>${esc(p.name)}${p.me ? ' (you)' : ''}</b></div>`;
    const act = el('div', { class: 'row' });
    row.append(act); body.append(row);
    if (p.me || OFFLINE) continue;
    act.append(el('a', { class: 'btn sm ghost', href: '/profile.html?u=' + encodeURIComponent(p.pid), target: '_blank' }, 'Profile'));
    const rep = el('button', { class: 'btn sm ghost', title: 'Report this player' }, '🚩'); rep.onclick = () => reportDialog({ type: 'player', target: p.pid, targetName: p.name, room: c.sk?.() }); act.append(rep);
    const btn = el('button', { class: 'btn sm primary' }, '…'); act.append(btn);
    const paint = rel => {
      btn.disabled = rel === 'sent' || rel === 'friends';
      btn.textContent = { none: 'Add friend', sent: 'Request sent', received: 'Accept request', friends: 'Friends ✓' }[rel] || 'Add friend';
      btn.onclick = async () => {
        try {
          if (rel === 'received') { await accept(p.pid); toast(`You and ${p.name} are now friends`); paint('friends'); }
          else { await sendRequest(p.pid); toast(`Friend request sent to ${p.name}`); paint('sent'); }
        } catch (e) { toast(e.message, { kind: 'bad' }); }
      };
    };
    relation(p.pid).then(paint).catch(() => paint('none'));
    if (canKick) {
      const k = el('button', { class: 'btn sm danger' }, 'Kick'); act.append(k);
      k.onclick = async () => { k.disabled = true; try { await kick(sk, p.pid); c.mp.drop(p.pid); row.remove(); toast(`${p.name} was removed from the server`); } catch (e) { toast('Couldn’t kick: ' + e.message, { kind: 'bad' }); k.disabled = false; } };
    }
  }
}
// invite friends to this exact server (they get a Join / Decline prompt)
async function inviteFriends(c) {
  const body = el('div', { html: spinnerHtml() });
  const m = modal({ title: 'Invite friends', body, actions: [{ label: 'Close' }] });
  const friends = await listFriends().catch(() => []);
  body.innerHTML = friends.length ? '' : '<p class="dim">No friends yet — add people from the Players list.</p>';
  const meta = c.meta?.() || {};
  for (const f of friends) {
    const row = el('div', { class: 'prow' });
    row.innerHTML = `<span class="pfp" style="background:${avatarColor(f.pid)}">${esc(initials(f.username))}</span><div class="grow"><b>${esc(f.username)}</b><div class="dim small">${f.status?.online ? 'Online' : 'Offline'}</div></div>`;
    const b = el('button', { class: 'btn sm primary' }, 'Invite'); row.append(b); body.append(row);
    b.onclick = async () => {
      b.disabled = true;
      try {
        if (meta.owner === ME.pid) await setMeta(c.sk(), { [`invited/${f.pid}`]: true });
        await invite(f.pid, { title: c.src.name, link: linkFor(c.src.room ? c.src.room.id : c.src.key, c.sid()), server: meta.name || '' });
        b.textContent = 'Invited ✓';
      } catch (e) { toast('Couldn’t invite: ' + e.message, { kind: 'bad' }); b.disabled = false; }
    };
  }
  return m;
}
const spinnerHtml = () => '<div class="spin-wrap"><div class="spinner"></div></div>';
function settingsTab(body, c) {
  const q = (key, label, html) => `<label for="q_${key}">${label}</label>${html}`;
  const s = S.load();
  body.innerHTML = `<div class="qset">
    ${q('quality', 'Graphics quality', `<select class="input" id="q_quality">${['auto', 'low', 'medium', 'high', 'ultra'].map(v => `<option value="${v}" ${s.quality === v ? 'selected' : ''}>${v[0].toUpperCase() + v.slice(1)}</option>`).join('')}</select>`)}
    ${q('sensitivity', 'Camera sensitivity', `<input type="range" id="q_sensitivity" min="0.2" max="3" step="0.05" value="${s.sensitivity}">`)}
    ${q('fov', 'Field of view', `<input type="range" id="q_fov" min="55" max="100" step="1" value="${s.fov}">`)}
    ${q('exposure', 'Brightness', `<input type="range" id="q_exposure" min="0.5" max="1.8" step="0.05" value="${s.exposure}">`)}
    ${q('volMaster', 'Volume', `<input type="range" id="q_volMaster" min="0" max="1" step="0.05" value="${s.volMaster}">`)}
    ${q('showFps', 'Show FPS', `<input type="checkbox" id="q_showFps" ${s.showFps ? 'checked' : ''}>`)}
    ${q('names', 'Show player names', `<input type="checkbox" id="q_names" ${s.names ? 'checked' : ''}>`)}
  </div><p class="dim small" style="margin-top:1rem">Graphics quality applies when you rejoin. <a href="/settings.html" target="_blank" style="color:var(--acc)">All settings →</a></p>`;
  body.querySelectorAll('input,select').forEach(i => i.oninput = () => {
    const key = i.id.slice(2), v = i.type === 'checkbox' ? i.checked : i.type === 'range' ? Number(i.value) : i.value;
    S.set(key, v);
    if (key === 'exposure') c.world.renderer.applySettings();
    if (key === 'quality') toast('Rejoin the room to use the new graphics quality.', { actions: [{ label: 'Rejoin now', primary: true, onClick: () => rejoin(c) }] });
  });
}
// rejoin the same server (if it's full by then, the normal join finds another one)
function rejoin(c) {
  const u = new URL(location.href), sid = c.sid?.();
  if (sid) u.searchParams.set('server', sid);
  location.href = u.pathname + u.search;
}
function helpTab(body) {
  body.innerHTML = isMobile()
    ? `<p><b>Move:</b> the stick at the bottom. Push it all the way to run.</p><p><b>Jump:</b> the ⤒ button. Hold it in water to swim up.</p><p><b>Look around:</b> drag anywhere. Pinch to zoom.</p><p><b>Chat:</b> 💬 · <b>Emotes:</b> 💃</p>`
    : `<p><b>W A S D</b> or arrow keys — move · <b>Shift</b> — run · <b>Space</b> — jump / swim up</p><p><b>Drag</b> with the mouse — look around · <b>Scroll</b> — zoom (all the way in for first person)</p><p><b>/</b> or <b>Enter</b> — chat · <b>G</b> — emote wheel (then 1–9) · <b>1–9</b> — equip a tool, <b>click</b> to use it · <b>E</b> — get in / out of a car (W/S drive, A/D steer, Space handbrake, hold F at a pump to refuel, R for a tow)</p><p><b>🚁 Helicopter:</b> <b>E</b> get in · <b>Space</b> start the engine and climb · <b>Shift</b> descend · <b>W S</b> nose down / up · <b>A D</b> bank · <b>Q R</b> turn · <b>H</b> hover hold · <b>V</b> cockpit view · <b>F</b> on a helipad to refuel and repair</p><p><b>🛥️ Yacht:</b> climb aboard at the stern, take the helm on the upper deck with <b>E</b>, <b>X</b> raises the anchor, <b>W S</b> throttle, <b>A D</b> steer. Friends can walk around while you sail.</p><p><b>🏡 Your house:</b> <b>B</b> to decorate · <b>Esc</b> — this menu${S.get('shiftLock') ? ' · <b>Ctrl</b> — shift lock' : ''}</p>`;
}

main().catch(e => fail(e));
