// A room's page: details, Play, likes, and the photo gallery people upload.
import { pageDone, pageFail } from '../core/page-loader.js';
import { requireAccount, ME } from '../core/auth.js';
import { $, el, esc, spinner, fmtCount, timeAgo, toast, modal, confirmBox, avatarColor, initials } from '../core/ui.js';
import { renderNav } from '../core/nav.js';
import { applyDeviceClass } from '../core/device.js';
import { getRoom, photos, addPhoto, deletePhoto, toggleLike, liked } from '../core/rooms.js';
import { compressImage } from '../core/images.js';
import { val, update, r } from '../core/firebase.js';
import { accessOf, accessLabel, canOpen, linkKey, askAccess } from '../core/access.js';
import { liveCount } from '../core/servers.js';
import { reportDialog } from '../core/moderation.js';
import { liveStreams, watchLink } from '../engine/stream.js';
import { listPasses, myPassesIn, buyPassFlow, fmtCoins } from '../core/passes.js';

const page = $('#page'), qs = new URLSearchParams(location.search), id = qs.get('id'), key = qs.get('k');

async function main() {
  await requireAccount();
  applyDeviceClass(); renderNav('home');
  page.innerHTML = spinner();
  const rm = id && await getRoom(id).catch(() => null);
  if (!rm || ((rm.hidden || rm.modHidden) && rm.owner !== ME.pid) || !(await canOpen(rm, key))) { page.innerHTML = '<div class="empty">This room isn’t available. It may be private or friends only, the link may be old, or it was deleted.</div>'; return; }
  document.title = rm.name + ' · Playerr';
  const mine = rm.owner === ME.pid, acc = accessOf(rm), k = acc === 'link' && key ? '&k=' + encodeURIComponent(key) : '';
  const live = await liveCount(id);
  page.innerHTML = `<div class="room-top">
      <div class="rthumb slides" id="slides" style="background-image:url('${esc(rm.thumb || '')}')"></div>
      <div class="room-info">
        <h1>${esc(rm.name)}</h1>
        <a class="row" href="/profile.html?u=${encodeURIComponent(rm.owner)}"><span class="pfp" style="background:${avatarColor(rm.owner)}">${esc(initials(rm.ownerName))}</span><span>by <b>${esc(rm.ownerName)}</b></span></a>
        <div class="stats"><div><b>${fmtCount(rm.visits)}</b><span>Visits</span></div><div><b id="likes">${fmtCount(rm.likes)}</b><span>Likes</span></div><div><b>${live}</b><span>Playing now</span></div><div><b>${rm.maxPlayers || 20}</b><span>Max players</span></div></div>
        <a class="btn primary play-btn" href="/play.html?room=${id}${k}">▶ Play</a>
        <div class="row" style="margin-top:.8rem"><button class="btn ghost" id="like">👍 Like</button>${mine ? `<a class="btn ghost" href="/studio.html?room=${id}">Edit in Studio</a>` : ''}<button class="btn ghost" id="share">Share</button>${mine ? '' : '<button class="btn ghost" id="reportRoom" title="Report this room">🚩 Report</button>'}<a class="btn ghost" href="/private.html?rk=${encodeURIComponent(id)}">🔒 Private room</a></div>
        ${rm.hidden ? '<p class="dim small">Only you can see this room while your account is deactivated.</p>' : acc !== 'public' ? `<p class="dim small">${accessLabel(acc)}${mine ? ' · <button class="linkish" id="who">Change</button>' : ''}</p>` : mine ? '<p class="dim small">🌍 Public · <button class="linkish" id="who">Change</button></p>' : ''}
      </div></div>
    <section class="section" id="passSec" style="display:none"><div class="section-head"><h2>Game passes</h2><span class="dim small">Bought with coins · perks work in this room</span></div><div class="pass-grid" id="passGrid"></div></section>
    <section class="section"><h2>About</h2><p class="dim" style="white-space:pre-wrap">${esc(rm.desc || 'No description yet.')}</p><p class="dim small">Updated ${timeAgo(rm.updatedAt)} · Created ${new Date(rm.createdAt).toLocaleDateString()}</p></section>
    <section class="section"><div class="section-head"><h2>Photos</h2><span class="dim small">${mine ? 'Your photos play as this room’s slideshow; the newest is its thumbnail' : 'From the room’s creator'}</span></div><div class="photos" id="ph">${spinner()}</div></section>`;
  const likeBtn = $('#like');
  const paintLike = on => { likeBtn.classList.toggle('primary', on); likeBtn.classList.toggle('ghost', !on); likeBtn.textContent = on ? '👍 Liked' : '👍 Like'; };
  liked(id).then(paintLike);
  likeBtn.onclick = async () => { const on = await toggleLike(id).catch(e => toast(e.message)); paintLike(on); const n = await val(`rooms/${id}/likes`); $('#likes').textContent = fmtCount(n); };
  const urlFor = x => location.origin + '/room.html?id=' + id + (x ? '&k=' + x : '');
  if (mine) $('#who')?.addEventListener('click', async () => {
    const next = await askAccess({ title: 'Who can play this room?', now: acc, id, url: urlFor }); if (!next || next === acc) return;
    try { await update(r('rooms/' + id), { access: next, public: next === 'public', editor: ME.pid }); location.reload(); } catch (e) { toast('Couldn’t change it: ' + e.message, { kind: 'bad' }); }
  });
  $('#share').onclick = async () => { const url = urlFor(acc === 'link' ? (mine ? await linkKey(id).catch(() => key) : key) : null); try { await navigator.share({ title: rm.name, url }); } catch { await navigator.clipboard.writeText(url); toast('Link copied'); } };
  $('#reportRoom')?.addEventListener('click', () => reportDialog({ type: 'room', target: id, targetName: rm.name, context: rm.desc, room: id }));
  renderPasses(rm);
  renderPhotos(rm);
  // 🔴 people streaming this room
  liveStreams(id).then(list => {
    if (!list.length) return;
    const box = el('div', { class: 'row', style: { gap: '.4rem', marginTop: '.6rem', flexWrap: 'wrap' } });
    for (const s of list.slice(0, 6)) box.append(el('a', { class: 'btn sm ghost', href: watchLink(s.id), html: `<span class="live-pill sm"><span class="live-dot"></span>LIVE</span> ${esc(s.n)}` }));
    page.querySelector('.room-info').append(box);
  }).catch(() => {});
}
async function renderPasses(rm) {
  const list = (await listPasses(id).catch(() => [])).filter(p => !p.removed);
  if (!list.length) return;
  const mine = await myPassesIn(id).catch(() => new Set());
  $('#passSec').style.display = '';
  const g = $('#passGrid'); g.innerHTML = '';
  for (const p of list) {
    const c = el('div', { class: 'pass-card' });
    const own = rm.owner === ME.pid || mine.has(p.id);
    c.innerHTML = `<div class="pc-top"><div class="buy-icon" style="background:linear-gradient(135deg,var(--acc),var(--acc2))">${esc(p.icon || '🎟️')}</div><div><b>${esc(p.name)}</b><div class="pc-price">🪙 ${fmtCoins(p.price)}</div></div></div>
      <ul>${p.perks.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    const b = el('button', { class: 'btn ' + (own ? 'ghost' : 'primary') }, own ? (rm.owner === ME.pid ? 'Your pass' : 'Owned ✓') : `Buy · 🪙 ${fmtCoins(p.price)}`);
    b.disabled = own;
    b.onclick = async () => { if (await buyPassFlow({ ...rm, id }, p)) { b.textContent = 'Owned ✓'; b.disabled = true; b.className = 'btn ghost'; } };
    c.append(b); g.append(c);
  }
}

let slideTimer = 0;
// the room's slideshow: the owner's photos, crossfading every 4 seconds (dots to jump)
function slideshow(list) {
  const box = $('#slides'); clearInterval(slideTimer);
  box.querySelectorAll('.slide, .slide-dots').forEach(x => x.remove());
  if (!list.length) return;
  box.style.backgroundImage = 'none';
  const slides = list.map((p, i) => { const s = el('div', { class: 'slide' + (i ? '' : ' on'), style: { backgroundImage: `url('${p.data}')` } }); box.append(s); return s; });
  if (slides.length < 2) return;
  const dots = el('div', { class: 'slide-dots' }); box.append(dots);
  let at = 0;
  const show = i => { at = (i + slides.length) % slides.length; slides.forEach((s, k) => s.classList.toggle('on', k === at)); [...dots.children].forEach((d, k) => d.classList.toggle('on', k === at)); };
  slides.forEach((_, i) => { const d = el('button', { class: i ? '' : 'on', 'aria-label': 'Photo ' + (i + 1) }); d.onclick = () => { show(i); restart(); }; dots.append(d); });
  const restart = () => { clearInterval(slideTimer); slideTimer = setInterval(() => show(at + 1), 4000); };
  restart();
}
async function renderPhotos(rm) {
  const box = $('#ph'), all = await photos(id).catch(() => []);
  const mine = rm.owner === ME.pid, list = all.filter(p => p.by === rm.owner);   // only the creator's photos are shown
  slideshow([...list].reverse());
  box.innerHTML = '';
  const up = el('label', { class: 'upload-tile', html: '<div>📷<br><b>Add a photo</b><br><span class="small">JPG or PNG</span></div>' });
  const inp = el('input', { type: 'file', accept: 'image/*', class: 'hide' }); up.append(inp);
  inp.onchange = async () => {
    const f = inp.files[0]; inp.value = ''; if (!f) return;
    try {
      const data = await compressImage(f), thumb = await compressImage(f, { maxSide: 640, maxBytes: 100000 });
      const body = el('div', { html: `<img src="${data}" style="width:100%;border-radius:12px"><input class="input" id="cap" maxlength="140" placeholder="Add a caption (optional)" style="margin-top:.7rem">` });
      const ok = await modal({ title: 'Upload photo', body, actions: [{ label: 'Cancel', value: false }, { label: 'Upload', primary: true, value: true, onClick: () => ({ cap: body.querySelector('#cap').value }) }] });
      if (!ok) return;
      await addPhoto(id, data, ok.cap, thumb); toast('Photo added to your slideshow', { kind: 'good' }); renderPhotos(rm);
    } catch (e) { toast(e.message, { kind: 'bad' }); }
  };
  if (mine) box.append(up);
  if (!list.length) box.append(el('div', { class: 'dim small', style: { alignSelf: 'center' }, text: mine ? 'No photos yet — add some to make your room’s slideshow.' : 'No photos yet.' }));
  list.forEach(p => {
    const t = el('div', { class: 'photo', style: { backgroundImage: `url('${p.data}')` } }, el('div', { class: 'pcap', text: (p.cap ? p.cap + ' · ' : '') + 'by ' + (p.n || 'someone') }));
    t.onclick = () => modal({ body: el('div', { class: 'lightbox', html: `<img src="${p.data}" alt=""><p class="dim small">${esc(p.cap || '')} — by ${esc(p.n || 'someone')}, ${timeAgo(p.at)}</p>` }), wide: true, actions: [{ label: 'Close' }] });
    if (mine) {
      const del = el('button', { class: 'btn sm danger pdel', 'aria-label': 'Delete photo' }, '✕');
      del.onclick = async e => { e.stopPropagation(); if (await confirmBox('Delete photo?', 'This photo will be removed for everyone.', 'Delete', true)) { await deletePhoto(id, p.id); renderPhotos(rm); } };
      t.append(del);
    }
    box.append(t);
  });
}
main().then(pageDone).catch(e => { pageFail(e);  page.innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
