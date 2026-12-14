/* Alotta Purchasing: sign-in and database connection (Supabase).
   The app itself (index.html) talks to the small `db`, `user` and `downloads`
   objects defined here, so the rest of the code does not depend on Supabase. */
(() => {
'use strict';
const cfg = window.APP_CONFIG || {};
let resolveReady;
window.APP_READY = new Promise(r => { resolveReady = r; });

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const configured = cfg.supabaseUrl && cfg.supabaseKey && !/YOUR-|PASTE/i.test(cfg.supabaseUrl + cfg.supabaseKey);

/* ---------------- sign-in screen ---------------- */
function screen(html){
  const el = $('#auth');
  el.hidden = false;
  el.querySelector('.auth-body').innerHTML = html;
}
function hideScreen(){ $('#auth').hidden = true; }
function msg(text, kind){ const m = $('#authMsg'); if(m){ m.textContent = text || ''; m.className = 'auth-msg ' + (kind || ''); } }

if(!configured){
  document.addEventListener('DOMContentLoaded', () => screen(`<h1>Almost there</h1>
    <p>The app is not connected to its database yet. Open <code>config.js</code> in the GitHub repository and paste the Supabase project URL and key, as described in step 4 of the setup guide.</p>`));
  return;
}

const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' }
});

let started = false, busy = false;
let pendingEmail = '';

function showEmailStep(note){
  screen(`<h1>Sign in</h1>
    <p>Sign in with your Alotta e-mail and password.</p>
    <form id="pwForm" novalidate>
      <label class="f"><span>E-mail</span><input id="authEmail" type="email" autocomplete="username" required value="${esc(pendingEmail)}" placeholder="name@alotta.com"></label>
      <label class="f"><span>Password</span><input id="authPw" type="password" autocomplete="current-password"></label>
      <button class="btn primary" type="submit" id="authPwBtn">Sign in</button>
      <button class="btn ghost" type="button" id="authLink">No password? E-mail me a sign-in link</button>
    </form>
    <p id="authMsg" class="auth-msg"></p>`);
  if(note) msg(note.text, note.kind);
  const getEmail = () => {
    const email = $('#authEmail').value.trim().toLowerCase();
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){ msg('Enter a valid e-mail address.', 'bad'); return null; }
    return email;
  };
  $('#pwForm').addEventListener('submit', async e => {
    e.preventDefault();
    const email = getEmail(); if(!email) return;
    const password = $('#authPw').value;
    if(!password){ msg('Enter your password, or use the sign-in link below.', 'bad'); return; }
    $('#authPwBtn').disabled = true; msg('Signing in…');
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if(error){
      $('#authPwBtn').disabled = false;
      msg(/invalid/i.test(error.message || '') ? 'Wrong e-mail or password.' : 'Could not sign in: ' + error.message, 'bad');
      return;
    }
    pendingEmail = email;
    afterLogin(data.session);
  });
  $('#authLink').addEventListener('click', async () => {
    const email = getEmail(); if(!email) return;
    $('#authLink').disabled = true; msg('Sending…');
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } });
    if(error){
      $('#authLink').disabled = false;
      const t = String(error.message || '');
      if(/signup|not allowed|not found|disabled/i.test(t)) msg('This e-mail address does not have access. Ask Stephan to add you.', 'bad');
      else if(/email rate limit/i.test(t)) msg('The free e-mail service sends at most 2 sign-in e-mails per hour for the whole app, and that limit is reached. Sign in with your password, or try again in an hour.', 'bad');
      else if(/seconds|rate|many/i.test(t)) msg('A sign-in e-mail was just sent. Wait a minute before asking for another.', 'bad');
      else msg('Could not send the e-mail: ' + t, 'bad');
      return;
    }
    pendingEmail = email;
    showCodeStep();
  });
  $(pendingEmail ? '#authPw' : '#authEmail').focus();
}

function showCodeStep(){
  screen(`<h1>Check your e-mail</h1>
    <p>We sent a sign-in link to <b>${esc(pendingEmail)}</b>. Open the e-mail on this device and click the link; the app opens signed in, and you can close this tab.</p>
    <p class="small">If the e-mail shows a 6-digit code instead, enter it here:</p>
    <form id="codeForm" novalidate>
      <label class="f"><span>Code</span><input id="authCode" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required placeholder="123456"></label>
      <button class="btn primary" type="submit" id="authVerify">Sign in</button>
      <button class="btn ghost" type="button" id="authBack">Use another e-mail</button>
    </form>
    <p id="authMsg" class="auth-msg"></p>`);
  $('#authBack').onclick = () => showEmailStep();
  $('#codeForm').addEventListener('submit', async e => {
    e.preventDefault();
    const token = $('#authCode').value.replace(/\s/g, '');
    if(!token){ msg('Enter the code, or click the link in the e-mail.', 'bad'); return; }
    $('#authVerify').disabled = true; msg('Checking…');
    const { data, error } = await sb.auth.verifyOtp({ email: pendingEmail, token, type: 'email' });
    if(error){ $('#authVerify').disabled = false; msg('That code did not work. Click the link in the e-mail, or request a new one.', 'bad'); return; }
    afterLogin(data.session);
  });
  $('#authCode').focus();
}

/* ---------------- adapters used by the app ---------------- */
const err = e => ({ code: e && e.code === '42501' ? 'invalid_argument' : 'unavailable', message: (e && e.message) || String(e) });
const colOf = p => p.split('/').slice(0, -1).join('/');
const rid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/-/g, '').slice(0, 20);
const snap = (path, data) => ({ id: path.split('/').pop(), exists: data != null, data: () => (data == null ? undefined : data), metadata: { fromCache: false, hasPendingWrites: false } });
const deepMerge = (a, b) => {
  const o = { ...(a || {}) };
  for(const k of Object.keys(b)){
    const v = b[k];
    if(v && typeof v === 'object' && !Array.isArray(v) && o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) o[k] = deepMerge(o[k], v);
    else o[k] = v;
  }
  return o;
};

const listeners = new Set();
let channel = null;
function broadcast(evt){ listeners.forEach(l => { try { l.onChange(evt); } catch(e){ console.error(e); } }); }
function resyncAll(){ listeners.forEach(l => l.resync()); }
function ensureChannel(){
  if(channel) return;
  channel = sb.channel('docs-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => {
      const rec = (p.new && p.new.path) ? p.new : p.old;
      if(!rec || !rec.path) return;
      if(p.eventType === 'DELETE') broadcast({ path: rec.path, data: null });
      else if(p.new && p.new.data !== undefined) broadcast({ path: rec.path, data: p.new.data });
      else resyncAll();
    })
    .subscribe(status => { if(status === 'SUBSCRIBED') resyncAll(); });
}
document.addEventListener('visibilitychange', () => { if(!document.hidden && started) resyncAll(); });
setInterval(() => { if(started && !document.hidden) resyncAll(); }, 120000);

function docRef(path){
  return {
    id: path.split('/').pop(), path,
    async get(){
      const { data, error } = await sb.from('docs').select('data').eq('path', path).maybeSingle();
      if(error) throw err(error);
      return snap(path, data ? data.data : null);
    },
    async set(d){
      const { error } = await sb.from('docs').upsert({ path, col: colOf(path), data: d });
      if(error) throw err(error);
      broadcast({ path, data: d });
    },
    async update(d){
      const { data: row, error } = await sb.from('docs').select('data').eq('path', path).maybeSingle();
      if(error) throw err(error);
      if(!row) throw { code: 'invalid_argument', message: 'Record does not exist' };
      const nd = deepMerge(row.data, d);
      const { error: e2 } = await sb.from('docs').update({ data: nd }).eq('path', path);
      if(e2) throw err(e2);
      broadcast({ path, data: nd });
    },
    async delete(){
      const { error } = await sb.from('docs').delete().eq('path', path);
      if(error) throw err(error);
      broadcast({ path, data: null });
    },
    async acquire(){ return { acquired: true }; },
    onSnapshot(next, onErr){
      let alive = true;
      const resync = async () => {
        const { data, error } = await sb.from('docs').select('data').eq('path', path).maybeSingle();
        if(!alive) return;
        if(error){ onErr && onErr(err(error)); return; }
        next(snap(path, data ? data.data : null));
      };
      const l = { onChange: e => { if(alive && e.path === path) next(snap(path, e.data)); }, resync };
      listeners.add(l); ensureChannel(); resync();
      return () => { alive = false; listeners.delete(l); };
    },
    collection(sub){ return colRef(path + '/' + sub); }
  };
}
function colRef(cpath){
  return {
    path: cpath,
    doc: id => docRef(cpath + '/' + (id || rid())),
    async add(d){ const r = docRef(cpath + '/' + rid()); await r.set(d); return r; },
    onSnapshot(next, onErr){
      let alive = true; const map = new Map();
      const emit = () => {
        if(!alive) return;
        const docs = [...map.keys()].sort().map(p => snap(p, map.get(p)));
        next({ docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } });
      };
      const resync = async () => {
        const { data, error } = await sb.from('docs').select('path,data').eq('col', cpath).range(0, 9999);
        if(!alive) return;
        if(error){ onErr && onErr(err(error)); return; }
        map.clear(); data.forEach(r => map.set(r.path, r.data)); emit();
      };
      const l = { onChange: e => { if(colOf(e.path) !== cpath) return; if(e.data == null) map.delete(e.path); else map.set(e.path, e.data); emit(); }, resync };
      listeners.add(l); ensureChannel(); resync();
      return () => { alive = false; listeners.delete(l); };
    }
  };
}

async function exportAll(){
  const out = []; let from = 0;
  for(;;){
    const { data, error } = await sb.from('docs').select('path,data,updated_at,updated_by').order('path').range(from, from + 999);
    if(error) throw err(error);
    out.push(...data);
    if(data.length < 1000) break;
    from += 1000;
  }
  return out;
}
async function restoreAll(docs){
  for(let i = 0; i < docs.length; i += 200){
    const chunk = docs.slice(i, i + 200).map(d => ({ path: d.path, col: colOf(d.path), data: d.data }));
    const { error } = await sb.from('docs').upsert(chunk);
    if(error) throw err(error);
  }
  resyncAll();
}

async function afterLogin(session){
  if(started || busy || !session) return;
  busy = true;
  const email = String(session.user.email || '').toLowerCase();
  const { data: members, error } = await sb.from('members').select('email,name');
  const list = (members || []).map(m => ({ email: String(m.email).toLowerCase(), name: m.name }));
  if(error){
    busy = false;
    await sb.auth.signOut();
    showEmailStep({ text: `Signed in, but the app could not read the members list (${error.message}). Run the latest supabase-setup.sql in the Supabase SQL Editor and try again.`, kind: 'bad' });
    return;
  }
  if(!list.some(m => m.email === email)){
    busy = false;
    await sb.auth.signOut();
    showEmailStep({ text: `${email} is not on the list of people with access. Ask Stephan to add you.`, kind: 'bad' });
    return;
  }
  started = true;
  const byEmail = Object.fromEntries(list.map(m => [m.email, m]));
  const meRow = byEmail[email];
  const me = { id: email, name: meRow.name, email, isOwner: false, canEdit: true, avatarUrl: '', color: '#427069' };

  const db = {
    doc: docRef, collection: colRef,
    async allocatePoNumber(entity){
      const { data, error } = await sb.rpc('allocate_po_number', { p_entity: entity });
      if(error) throw new Error(error.message || 'Could not reserve a PO number.');
      return data;
    },
    exportAll, restoreAll
  };
  const user = {
    me: async () => me, id: async () => email, name: async () => me.name, email: async () => email,
    isOwner: async () => false, canEdit: async () => true, can: async () => true,
    profiles: async ids => {
      const out = {};
      (Array.isArray(ids) ? ids : [ids]).forEach(id => {
        const m = byEmail[String(id || '').toLowerCase()];
        out[id] = { id, name: m ? m.name : (String(id || '').includes('@') ? id : ''), email: m ? m.email : null, avatarUrl: '', color: '#427069', isMe: id === email, guest: false };
      });
      return out;
    },
    search: async () => []
  };
  const downloads = {
    async save({ filename, data }){
      const blob = data instanceof Blob ? data : new Blob([data]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return { status: 'saved' };
    }
  };
  window.APP_ACCOUNT = { email, name: me.name, members: list,
    signOut: async () => { await sb.auth.signOut(); location.reload(); },
    changePassword: async pw => { const { error } = await sb.auth.updateUser({ password: pw }); if(error) throw new Error(error.message); } };
  window.claude = { use: async n => ({ db, user, downloads })[n] ?? null };
  if(location.hash && /access_token|error/.test(location.hash)) history.replaceState(null, '', location.pathname);
  hideScreen();
  resolveReady();
}

async function start(){
  sb.auth.onAuthStateChange((event, session) => { if(session && !started && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) setTimeout(() => afterLogin(session), 0); });
  const { data } = await sb.auth.getSession();
  if(data && data.session) afterLogin(data.session);
  else if(/error_description/.test(location.hash)) showEmailStep({ text: 'That sign-in link has expired or was already used. Request a new one.', kind: 'bad' });
  else showEmailStep();
}
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
