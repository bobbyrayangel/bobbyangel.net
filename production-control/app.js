/* Production Control Dashboard: public demo of a real, private client app.
   The production app stores parts, jobs and assemblies in Supabase (Postgres),
   signs people in with Supabase Auth, and enforces the role checks in can()
   with row-level security policies. This demo runs only in the browser: data
   is fictional and kept in localStorage, and a role picker replaces sign-in.
   Details: /production-control/technical/ */
(function () {
  'use strict';

  var KEY = 'pcd-demo-v2', SKEY = 'pcd-demo-session';
  var STATIONS = ['Saw', 'CNC', 'Weld', 'QC', 'Paint', 'Assembly', 'Shipped'];
  var SHIPPED = STATIONS.length - 1, ASSEMBLY = SHIPPED - 1;
  var ROLES = {
    admin: { label: 'Admin', blurb: 'Full access: every part and stage, holds, new parts, user roles, settings and data reset.' },
    superuser: { label: 'Superuser', blurb: 'Plans the floor: moves any part to any stage, places and releases holds, adds parts, exports.' },
    lead: { label: 'Lead', blurb: 'Runs one station: moves its own parts to the next stage, flags holds on them, adds notes. Read-only elsewhere.' }
  };
  var DAY = 864e5;

  /* ---------- helpers ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function today() { var d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function iso(t) { var d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function fromIso(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]).getTime(); }
  function shortDate(s) { return new Date(fromIso(s)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
  function stamp(t) { return new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function rng(seed) { return function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }

  /* ---------- fictional seed data ---------- */
  function seed() {
    var r = rng(20261204), t0 = today(), now = Date.now();
    function pick(a) { return a[Math.floor(r() * a.length)]; }
    var customers = ['Customer A', 'Customer B', 'Customer C', 'Customer D'];
    var jobs = [], assemblies = [], parts = [];
    var asmNames = ['Lift frame assembly', 'Machine guard assembly', 'Conveyor stand', 'Control cabinet frame', 'Hoist trolley', 'Platform rail kit', 'Pump skid base', 'Tool cart'];
    var partNames = ['Base plate', 'Mounting bracket', 'Side rail', 'Gusset', 'Pivot pin', 'Cover panel', 'Hinge arm', 'Spacer block', 'Cross member', 'Handle', 'End cap', 'Support leg', 'Clevis', 'Wear strip'];
    var pn = 10400, an = 500;
    for (var j = 0; j < 4; j++) {
      var job = { id: 'J-' + (2611 + j), customer: customers[j], due: iso(t0 + (6 + j * 5) * DAY), pri: j + 1 };
      jobs.push(job);
      for (var a = 0; a < 2; a++) {
        var asm = { pn: 'A-' + (an++), desc: asmNames[j * 2 + a], job: job.id, due: iso(fromIso(job.due) - 2 * DAY), qty: 1 + Math.floor(r() * 4) };
        assemblies.push(asm);
        var n = 4 + Math.floor(r() * 4);
        // later jobs sit earlier in the route
        var bias = 4.2 - j * 1.1;
        for (var k = 0; k < n; k++) {
          var stage = Math.max(0, Math.min(SHIPPED, Math.round(bias + (r() - 0.5) * 3.2)));
          var dueOff = (fromIso(asm.due) - t0) / DAY - Math.floor(r() * 4) - (j === 0 && k === 0 ? 7 : 0);
          var p = {
            id: 'p' + pn, pn: 'P-' + (pn++), desc: partNames[(j * 3 + a * 5 + k) % partNames.length], job: job.id, asm: asm.pn,
            qty: asm.qty * (1 + Math.floor(r() * 3)), stage: stage === SHIPPED ? ASSEMBLY : stage,
            due: iso(t0 + dueOff * DAY), hold: null, moved: now - Math.floor(r() * 4 * DAY), notes: []
          };
          parts.push(p);
        }
      }
    }
    // shape the story: one assembly ready to build, two blocked by holds, two parts shipped
    function ofAsm(i) { return parts.filter(function (p) { return p.asm === assemblies[i].pn; }); }
    ofAsm(0).forEach(function (p) { p.stage = Math.max(p.stage, ASSEMBLY); });
    ofAsm(0)[1].stage = SHIPPED; ofAsm(0)[2].stage = SHIPPED;
    var h1 = ofAsm(2)[1], h2 = ofAsm(5)[0];
    h1.hold = { reason: 'Material short: waiting on plate', by: 'Dana (Superuser)', t: now - 5 * 36e5 };
    h2.hold = { reason: 'QC reject: hole position out of tolerance', by: 'Priya (Lead, QC)', t: now - 26 * 36e5 };
    var cncPart = parts.filter(function (p) { return p.stage === 1; })[0] || parts[parts.length - 1];
    cncPart.notes.push({ t: now - 3 * 36e5, by: 'Marco (Lead, CNC)', text: 'Program proved out, running the balance second shift.' });
    var users = [
      { name: 'Alex Rivera', email: 'alex@example.com', role: 'admin', station: null },
      { name: 'Dana Brooks', email: 'dana@example.com', role: 'superuser', station: null },
      { name: 'Marco Silva', email: 'marco@example.com', role: 'lead', station: 1 },
      { name: 'Priya Shah', email: 'priya@example.com', role: 'lead', station: 3 },
      { name: 'Sam Okafor', email: 'sam@example.com', role: 'lead', station: 2 }
    ];
    var log = [
      { t: now - 3 * 36e5, by: 'Marco (Lead, CNC)', text: 'Note on ' + cncPart.pn },
      { t: now - 5 * 36e5, by: 'Dana (Superuser)', text: h1.pn + ' put on hold: material short' },
      { t: now - 26 * 36e5, by: 'Priya (Lead, QC)', text: h2.pn + ' put on hold: QC reject' }
    ];
    return { v: 2, base: iso(t0), jobs: jobs, assemblies: assemblies, parts: parts, users: users, log: log, settings: { riskDays: 3 } };
  }

  /* ---------- store ---------- */
  var D, me, ui = { tab: 'floor', q: '', job: '', status: '', stage: '' };
  function load() {
    try { D = JSON.parse(localStorage.getItem(KEY)); } catch (e) { D = null; }
    if (!D || D.v !== 2 || !Array.isArray(D.parts)) { D = seed(); save(); }
    // keep the demo current: slide every due date forward by the days since it was seeded
    var shift = D.base ? Math.round((today() - fromIso(D.base)) / DAY) : 0;
    if (shift > 0) {
      [D.jobs, D.assemblies, D.parts].forEach(function (list) { list.forEach(function (x) { x.due = iso(fromIso(x.due) + shift * DAY); }); });
      D.base = iso(today()); save();
    }
    try { me = JSON.parse(sessionStorage.getItem(SKEY)); } catch (e) { me = null; }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { toast('Could not save in this browser.', true); } }
  function part(id) { for (var i = 0; i < D.parts.length; i++) if (D.parts[i].id === id) return D.parts[i]; return null; }
  function who() { return me.name.split(' ')[0] + ' (' + ROLES[me.role].label + (me.role === 'lead' ? ', ' + STATIONS[me.station] : '') + ')'; }
  function record(text) { D.log.unshift({ t: Date.now(), by: who(), text: text }); if (D.log.length > 200) D.log.length = 200; }

  /* ---------- permissions ---------- */
  // Mirrors what row-level security would enforce in Postgres.
  function can(action, p) {
    if (!me) return false;
    var r = me.role, power = r === 'admin' || r === 'superuser';
    switch (action) {
      case 'advance': return !!p && p.stage < SHIPPED && !p.hold && (power || (r === 'lead' && p.stage === me.station));
      case 'setStage': return power;
      case 'hold': return !!p && p.stage < SHIPPED && (power || (r === 'lead' && p.stage === me.station));
      case 'release': return !!p && !!p.hold && power;
      case 'note': return true;
      case 'addPart': case 'export': return power;
      case 'users': case 'settings': case 'reset': return r === 'admin';
    }
    return false;
  }
  function whyNot(action, p) {
    if (action === 'release') return 'Only superusers and admins can release a hold.';
    if (action === 'advance' && p && p.hold) return 'Release the hold before moving this part.';
    if (me.role === 'lead' && p && p.stage !== me.station) return 'Leads can change parts at their own station (' + STATIONS[me.station] + ') only.';
    return '';
  }

  /* ---------- status ---------- */
  function status(p) {
    if (p.stage === SHIPPED) return { k: 'done', l: 'Shipped' };
    if (p.hold) return { k: 'held', l: 'On hold' };
    var days = (fromIso(p.due) - today()) / DAY;
    if (days < 0) return { k: 'late', l: 'Late' };
    if (days <= D.settings.riskDays) return { k: 'risk', l: 'At risk' };
    return { k: 'ok', l: 'On track' };
  }
  function asmStatus(a) {
    var ps = D.parts.filter(function (p) { return p.asm === a.pn; });
    var held = ps.some(function (p) { return p.hold; });
    var ready = ps.every(function (p) { return p.stage >= ASSEMBLY; });
    var shipped = ps.every(function (p) { return p.stage === SHIPPED; });
    var pct = ps.length ? Math.round(ps.reduce(function (s, p) { return s + Math.min(p.stage, ASSEMBLY); }, 0) / (ps.length * ASSEMBLY) * 100) : 0;
    var days = (fromIso(a.due) - today()) / DAY, s;
    if (shipped) s = { k: 'done', l: 'Shipped' };
    else if (held) s = { k: 'held', l: 'Blocked' };
    else if (ready) s = { k: 'ready', l: 'Ready to build' };
    else if (days < 0) s = { k: 'late', l: 'Late' };
    else if (days <= D.settings.riskDays) s = { k: 'risk', l: 'At risk' };
    else s = { k: 'ok', l: 'In progress' };
    var gating = ps.filter(function (p) { return p.stage < ASSEMBLY; }).sort(function (x, y) { return x.stage - y.stage; })[0];
    return { parts: ps, pct: pct, s: s, gating: gating };
  }

  /* ---------- rendering ---------- */
  var app = $('#app');
  function render() { if (!me) renderLogin(); else renderApp(); }

  function renderLogin() {
    var stOpts = STATIONS.slice(0, SHIPPED).map(function (s, i) { return '<option value="' + i + '">' + esc(s) + '</option>'; }).join('');
    app.innerHTML =
      '<section class="login">' +
      '<div><h1>Production Control Dashboard</h1>' +
      '<p class="lead">Follow every part number through the shop, from saw to shipping, and see which assemblies are ready to build. What each person can change depends on their role.</p>' +
      '<p class="muted" style="font-size:15px;margin:0 0 8px">In the full build:</p><ol>' +
      '<li>The page is served from a private GitHub repo through Cloudflare Pages.</li>' +
      '<li>People sign in with Google or Microsoft through Supabase Auth.</li>' +
      '<li>Parts, jobs and assemblies live in Supabase Postgres tables.</li>' +
      '<li>Row-level security enforces the role rights shown here on the server.</li></ol></div>' +
      '<form class="signin" id="login"><h2>Sign in to the demo</h2><p class="muted" style="margin:0;font-size:14px">Pick a role to see what it can do. There is no password: this replaces the OAuth step.</p>' +
      '<div class="roles">' + Object.keys(ROLES).map(function (k, i) {
        return '<label class="role-opt"><input type="radio" name="role" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + ROLES[k].label + '</b><span>' + esc(ROLES[k].blurb) + '</span></label>';
      }).join('') + '</div>' +
      '<label class="field" id="st-field" hidden>Your station<select name="station">' + stOpts + '</select></label>' +
      '<label class="field">Your name<input type="text" name="name" value="Guest User" maxlength="40" autocomplete="off"></label>' +
      '<button class="b pri" type="submit" style="width:100%">Enter dashboard</button>' +
      '<p class="fine">Demo data is fictional. Anything you change stays in this browser, and admins can reset it.</p></form></section>';
    var f = $('#login');
    f.addEventListener('change', function () { $('#st-field').hidden = f.role.value !== 'lead'; });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var role = f.role.value;
      me = { name: (f.name.value || '').trim() || 'Guest User', role: role, station: role === 'lead' ? +f.station.value : null };
      sessionStorage.setItem(SKEY, JSON.stringify(me));
      ui.tab = 'floor';
      render();
    });
  }

  function tabsFor() {
    var t = [['floor', 'Floor'], ['parts', 'Parts'], ['assemblies', 'Assemblies'], ['activity', 'Activity'], ['access', 'Access']];
    return t;
  }

  function renderApp() {
    var open = D.parts.filter(function (p) { return p.stage < SHIPPED; });
    var cnt = { late: 0, risk: 0, held: 0 };
    open.forEach(function (p) { var k = status(p).k; if (cnt[k] != null) cnt[k]++; });
    var ready = D.assemblies.filter(function (a) { return asmStatus(a).s.k === 'ready'; }).length;
    app.innerHTML =
      '<div class="bar"><h1>Production Control</h1><div class="who"><span>' + esc(me.name) + '</span>' +
      '<span class="pill ' + me.role + '">' + ROLES[me.role].label + (me.role === 'lead' ? ' · ' + esc(STATIONS[me.station]) : '') + '</span>' +
      '<button class="b sm" data-act="signout">Sign out</button></div></div>' +
      '<div class="kpis">' +
      kpi(open.length, 'Open parts', '') + kpi(cnt.late, 'Late', 'bad') + kpi(cnt.risk, 'At risk (' + D.settings.riskDays + ' days)', 'warn') +
      kpi(cnt.held, 'On hold', 'hold') + kpi(ready + ' / ' + D.assemblies.length, 'Assemblies ready', 'ok') + '</div>' +
      '<div class="tabs" role="tablist">' + tabsFor().map(function (t) {
        return '<button class="tab" role="tab" data-tab="' + t[0] + '" aria-selected="' + (ui.tab === t[0]) + '">' + t[1] + '</button>';
      }).join('') + '</div><div id="view"></div>';
    var v = $('#view');
    ({ floor: viewFloor, parts: viewParts, assemblies: viewAssemblies, activity: viewActivity, access: viewAccess })[ui.tab](v);
  }
  function kpi(n, l, k) { return '<div class="kpi ' + k + '"><b>' + esc(n) + '</b><span>' + esc(l) + '</span></div>'; }

  function filterBar(withStage) {
    var jobs = D.jobs.map(function (j) { return '<option value="' + j.id + '"' + (ui.job === j.id ? ' selected' : '') + '>' + j.id + ' · ' + esc(j.customer) + '</option>'; }).join('');
    var sts = [['', 'All statuses'], ['late', 'Late'], ['risk', 'At risk'], ['held', 'On hold'], ['ok', 'On track'], ['done', 'Shipped']]
      .map(function (s) { return '<option value="' + s[0] + '"' + (ui.status === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('');
    var stg = withStage ? '<select data-f="stage" aria-label="Stage"><option value="">All stages</option>' + STATIONS.map(function (s, i) {
      return '<option value="' + i + '"' + (ui.stage === String(i) ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select>' : '';
    return '<div class="tools"><input type="search" data-f="q" placeholder="Search part number or description" aria-label="Search parts" value="' + esc(ui.q) + '">' +
      '<select data-f="job" aria-label="Job"><option value="">All jobs</option>' + jobs + '</select>' +
      '<select data-f="status" aria-label="Status">' + sts + '</select>' + stg +
      (can('addPart') ? '<button class="b sm" data-act="add">Add part</button>' : '') +
      (can('export') ? '<button class="b sm" data-act="export">Export CSV</button>' : '') + '</div>';
  }
  function matches(p) {
    var q = ui.q.trim().toLowerCase();
    if (q && (p.pn + ' ' + p.desc + ' ' + p.asm).toLowerCase().indexOf(q) < 0) return false;
    if (ui.job && p.job !== ui.job) return false;
    if (ui.status && status(p).k !== ui.status) return false;
    if (ui.stage !== '' && p.stage !== +ui.stage) return false;
    return true;
  }
  function byUrgency(a, b) {
    var o = { held: 0, late: 1, risk: 2, ok: 3, done: 4 };
    return (o[status(a).k] - o[status(b).k]) || a.due.localeCompare(b.due) || a.pn.localeCompare(b.pn);
  }

  function viewFloor(v) {
    var ps = D.parts.filter(matches);
    v.innerHTML = filterBar(false) + '<div class="board">' + STATIONS.map(function (s, i) {
      var list = ps.filter(function (p) { return p.stage === i; }).sort(byUrgency);
      var shown = i === SHIPPED ? list.slice(0, 6) : list;
      return '<section class="col' + (me.role === 'lead' && me.station === i ? ' mine' : '') + '" aria-label="' + s + '"><h3>' + s + ' <small>' + list.length + '</small></h3><div class="list">' +
        (shown.map(card).join('') || '<p class="more">No parts</p>') +
        (list.length > shown.length ? '<p class="more">+' + (list.length - shown.length) + ' more in Parts</p>' : '') + '</div></section>';
    }).join('') + '</div>';
  }
  function card(p) {
    var s = status(p);
    return '<button class="card-p ' + s.k + '" data-part="' + p.id + '"><span class="pn">' + esc(p.pn) + '</span><span class="d">' + esc(p.desc) + '</span>' +
      '<span class="meta"><span>' + esc(p.job) + '</span><span>Qty ' + p.qty + '</span><span>Due ' + shortDate(p.due) + '</span>' +
      (s.k !== 'ok' ? '<span class="st ' + s.k + '">' + s.l + '</span>' : '') + '</span></button>';
  }

  function viewParts(v) {
    var ps = D.parts.filter(matches).sort(byUrgency);
    v.innerHTML = filterBar(true) + '<div class="tbl-wrap"><table><thead><tr><th>Part</th><th>Description</th><th>Job</th><th>Assembly</th><th>Qty</th><th>Stage</th><th>Due</th><th>Status</th></tr></thead><tbody>' +
      (ps.map(function (p) {
        var s = status(p);
        return '<tr data-part="' + p.id + '" tabindex="0"><td>' + esc(p.pn) + '</td><td>' + esc(p.desc) + '</td><td>' + esc(p.job) + '</td><td class="mono">' + esc(p.asm) +
          '</td><td>' + p.qty + '</td><td>' + STATIONS[p.stage] + '</td><td>' + shortDate(p.due) + '</td><td><span class="st ' + s.k + '">' + s.l + '</span></td></tr>';
      }).join('') || '<tr><td colspan="8" class="muted">No parts match these filters.</td></tr>') + '</tbody></table></div>' +
      '<p class="note">' + ps.length + ' of ' + D.parts.length + ' parts shown.</p>';
  }

  function viewAssemblies(v) {
    var list = D.assemblies.filter(function (a) { return !ui.job || a.job === ui.job; });
    var jobs = D.jobs.map(function (j) { return '<option value="' + j.id + '"' + (ui.job === j.id ? ' selected' : '') + '>' + j.id + ' · ' + esc(j.customer) + ' · due ' + shortDate(j.due) + '</option>'; }).join('');
    v.innerHTML = '<div class="tools"><select data-f="job" aria-label="Job"><option value="">All jobs</option>' + jobs + '</select>' +
      '<span class="muted" style="font-size:14px">An assembly is ready when every part on its bill of materials has reached Assembly.</span></div>' +
      '<div class="asms">' + list.map(function (a) {
        var x = asmStatus(a);
        return '<article class="asm"><h3><span>' + esc(a.desc) + '<br><span class="mono muted" style="font-size:13px;font-weight:500">' + esc(a.pn) + ' · ' + esc(a.job) + ' · qty ' + a.qty + ' · due ' + shortDate(a.due) + '</span></span><span class="st ' + x.s.k + '">' + x.s.l + '</span></h3>' +
          '<div class="prog" role="progressbar" aria-label="Parts progress" aria-valuenow="' + x.pct + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + x.pct + '%"></i></div>' +
          '<p class="why">' + x.pct + '% of the way to Assembly' + (x.gating ? ' · furthest behind: <span class="mono">' + esc(x.gating.pn) + '</span> at ' + STATIONS[x.gating.stage] : '') + '</p>' +
          '<div class="comp">' + x.parts.map(function (p) {
            var s = status(p);
            return '<button data-part="' + p.id + '"><span><span class="mono">' + esc(p.pn) + '</span> ' + esc(p.desc) + ' ×' + p.qty + '</span><span>' + STATIONS[p.stage] + (s.k !== 'ok' ? ' <span class="st ' + s.k + '">' + s.l + '</span>' : '') + '</span></button>';
          }).join('') + '</div></article>';
      }).join('') + '</div>';
  }

  function viewActivity(v) {
    v.innerHTML = '<ul class="log">' + (D.log.map(function (e) {
      return '<li><time>' + stamp(e.t) + '</time><span><b>' + esc(e.by) + '</b> · ' + esc(e.text) + '</span></li>';
    }).join('') || '<li><span class="muted">No activity yet.</span></li>') + '</ul>';
  }

  function viewAccess(v) {
    var rows = [
      ['See every part, job and assembly', 'y', 'y', 'y'],
      ['Add notes to any part', 'y', 'y', 'y'],
      ['Move a part to the next stage', 'y', 'y', 's:Own station only'],
      ['Flag a hold', 'y', 'y', 's:Own station only'],
      ['Release a hold', 'y', 'y', 'n'],
      ['Move a part to any stage', 'y', 'y', 'n'],
      ['Add parts and export', 'y', 'y', 'n'],
      ['Change user roles and settings', 'y', 'n', 'n'],
      ['Reset the demo data', 'y', 'n', 'n']
    ];
    function cell(c) { return c === 'y' ? '<td class="y">Yes</td>' : c === 'n' ? '<td class="n">No</td>' : '<td class="s">' + esc(c.slice(2)) + '</td>'; }
    var admin = can('users');
    var users = '<div class="tbl-wrap"><table class="matrix" style="min-width:0"><thead><tr><th>Person</th><th>Role</th><th>Station</th></tr></thead><tbody>' +
      D.users.map(function (u, i) {
        var role = admin ? '<select data-user="' + i + '" data-k="role" aria-label="Role for ' + esc(u.name) + '">' + Object.keys(ROLES).map(function (k) { return '<option value="' + k + '"' + (u.role === k ? ' selected' : '') + '>' + ROLES[k].label + '</option>'; }).join('') + '</select>' : ROLES[u.role].label;
        var st = u.role !== 'lead' ? '<span class="muted">All</span>' : admin ? '<select data-user="' + i + '" data-k="station" aria-label="Station for ' + esc(u.name) + '">' + STATIONS.slice(0, SHIPPED).map(function (s, j) { return '<option value="' + j + '"' + (u.station === j ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select>' : STATIONS[u.station];
        return '<tr><td>' + esc(u.name) + '<br><span class="muted mono" style="font-size:12px">' + esc(u.email) + '</span></td><td>' + role + '</td><td>' + st + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    v.innerHTML = '<div class="grid2"><section class="panel"><h2>What each role can do</h2><div class="tbl-wrap"><table class="matrix"><thead><tr><th>Action</th><th>Admin</th><th>Superuser</th><th>Lead</th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><td>' + esc(r[0]) + '</td>' + cell(r[1]) + cell(r[2]) + cell(r[3]) + '</tr>'; }).join('') + '</tbody></table></div>' +
      '<p class="note">You are signed in as <b>' + ROLES[me.role].label + '</b>. Buttons you are not allowed to use are turned off, with the reason shown.</p></section>' +
      '<section class="panel"><h2>People</h2>' + users + (admin ? '' : '<p class="note">Only admins can change roles.</p>') +
      '<h2 style="margin-top:18px">Settings</h2>' +
      '<label class="field">Mark parts “at risk” this many days before due<input type="number" min="1" max="14" id="riskDays" value="' + D.settings.riskDays + '"' + (can('settings') ? '' : ' disabled') + '></label>' +
      (can('reset') ? '<button class="b warn" data-act="reset">Reset demo data</button>' : '<p class="note">Only admins can change settings or reset the data.</p>') + '</section></div>';
  }

  /* ---------- part drawer ---------- */
  var drawer = $('#drawer'), lastFocus = null;
  function openPart(id) {
    var p = part(id); if (!p) return;
    lastFocus = document.activeElement;
    var s = status(p), a = D.assemblies.filter(function (x) { return x.pn === p.asm; })[0], j = D.jobs.filter(function (x) { return x.id === p.job; })[0];
    function btn(act, label, cls) {
      var ok = can(act, p), why = ok ? '' : whyNot(act, p);
      return '<button class="b ' + (cls || '') + '" data-pact="' + act + '"' + (ok ? '' : ' disabled title="' + esc(why) + '"') + '>' + label + '</button>';
    }
    var reasons = (p.stage < SHIPPED ? [p.hold ? 'release' : 'hold', 'advance'] : []).filter(function (x) { return !can(x, p); }).map(function (x) { return whyNot(x, p); }).filter(Boolean);
    var stageSel = can('setStage') ? '<label class="field" style="margin:0">Set stage<select data-pact="setStage">' + STATIONS.map(function (st, i) { return '<option value="' + i + '"' + (p.stage === i ? ' selected' : '') + '>' + st + '</option>'; }).join('') + '</select></label>' : '';
    drawer.innerHTML = '<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="dh">' +
      '<button class="b sm x" data-pact="close">Close</button>' +
      '<div><h2 id="dh">' + esc(p.pn) + '</h2><p style="margin:2px 0 6px">' + esc(p.desc) + '</p><span class="st ' + s.k + '">' + s.l + '</span></div>' +
      '<dl><dt>Job</dt><dd>' + esc(p.job) + (j ? ' · ' + esc(j.customer) : '') + '</dd><dt>Assembly</dt><dd>' + esc(p.asm) + (a ? ' · ' + esc(a.desc) : '') + '</dd>' +
      '<dt>Quantity</dt><dd>' + p.qty + '</dd><dt>Due</dt><dd>' + shortDate(p.due) + '</dd><dt>Last move</dt><dd>' + stamp(p.moved) + '</dd></dl>' +
      (p.hold ? '<p class="panel" style="margin:0;border-color:var(--hold)"><b style="color:var(--hold)">On hold:</b> ' + esc(p.hold.reason) + '<br><span class="muted" style="font-size:13px">' + esc(p.hold.by) + ' · ' + stamp(p.hold.t) + '</span></p>' : '') +
      '<div><b style="font-size:14px">Route</b><ol class="route">' + STATIONS.map(function (st, i) {
        return '<li class="' + (i < p.stage ? 'done' : i === p.stage ? 'now' : '') + '"><span class="dot"></span><span>' + st + '</span><span class="muted" style="font-size:12px">' + (i < p.stage ? 'Done' : i === p.stage ? 'Here now' : '') + '</span></li>';
      }).join('') + '</ol></div>' +
      '<div class="acts">' + (p.stage < SHIPPED ? btn('advance', 'Move to ' + STATIONS[p.stage + 1], 'pri') : '') +
      (p.hold ? btn('release', 'Release hold') : p.stage < SHIPPED ? btn('hold', 'Put on hold', 'warn') : '') + '</div>' +
      (reasons.length ? '<p class="why">' + esc(reasons[0]) + '</p>' : '') + stageSel +
      '<div><b style="font-size:14px">Notes</b><div class="notes" style="margin-top:8px">' + (p.notes.map(function (n) {
        return '<div>' + esc(n.text) + '<small>' + esc(n.by) + ' · ' + stamp(n.t) + '</small></div>';
      }).join('') || '<span class="muted" style="font-size:14px">No notes yet.</span>') + '</div>' +
      '<label class="field" style="margin:10px 0 6px">Add a note<textarea id="note" maxlength="300"></textarea></label><button class="b sm" data-pact="note">Save note</button></div></div>';
    drawer.dataset.part = id;
    drawer.hidden = false;
    $('.x', drawer).focus();
  }
  function closeDrawer() { drawer.hidden = true; drawer.innerHTML = ''; delete drawer.dataset.part; if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus(); }
  function refresh(keepId) { save(); renderApp(); if (keepId) openPart(keepId); }

  function partAction(act, p, el) {
    if (act === 'close') return closeDrawer();
    if (act !== 'setStage' && act !== 'note' && !can(act, p)) { toast(whyNot(act, p) || 'Your role cannot do that.', true); return; }
    if (act === 'advance') {
      p.stage++; p.moved = Date.now();
      record(p.pn + ' moved ' + STATIONS[p.stage - 1] + ' → ' + STATIONS[p.stage]);
      toast(p.pn + ' moved to ' + STATIONS[p.stage]);
    } else if (act === 'hold') {
      var reason = (prompt('Why is ' + p.pn + ' on hold?') || '').trim();
      if (!reason) return;
      p.hold = { reason: reason.slice(0, 160), by: who(), t: Date.now() };
      record(p.pn + ' put on hold: ' + p.hold.reason);
      toast(p.pn + ' is on hold');
    } else if (act === 'release') {
      p.hold = null; record(p.pn + ' hold released'); toast('Hold released');
    } else if (act === 'setStage') {
      if (!can('setStage')) return;
      var to = +el.value; if (to === p.stage) return;
      record(p.pn + ' set ' + STATIONS[p.stage] + ' → ' + STATIONS[to]);
      p.stage = to; p.moved = Date.now(); toast(p.pn + ' set to ' + STATIONS[to]);
    } else if (act === 'note') {
      var t = ($('#note').value || '').trim(); if (!t) return;
      p.notes.push({ t: Date.now(), by: who(), text: t }); record('Note on ' + p.pn); toast('Note saved');
    }
    refresh(p.id);
  }

  function addPart() {
    lastFocus = document.activeElement;
    var asmOpts = D.assemblies.map(function (a) { return '<option value="' + a.pn + '">' + a.pn + ' · ' + esc(a.desc) + ' (' + a.job + ')</option>'; }).join('');
    drawer.innerHTML = '<form class="sheet" id="addf" role="dialog" aria-modal="true" aria-labelledby="ah"><button type="button" class="b sm x" data-pact="close">Close</button><h2 id="ah" style="font-family:inherit">Add a part</h2>' +
      '<div class="form"><label class="full">Assembly<select name="asm">' + asmOpts + '</select></label>' +
      '<label>Part number<input name="pn" required maxlength="20" placeholder="P-20001"></label><label>Quantity<input name="qty" type="number" min="1" value="1" required></label>' +
      '<label class="full">Description<input name="desc" required maxlength="60"></label>' +
      '<label>Due date<input name="due" type="date" required value="' + iso(today() + 10 * DAY) + '"></label>' +
      '<label>Starting stage<select name="stage">' + STATIONS.slice(0, SHIPPED).map(function (s, i) { return '<option value="' + i + '">' + s + '</option>'; }).join('') + '</select></label></div>' +
      '<button class="b pri" type="submit">Add part</button></form>';
    drawer.hidden = false;
    $('.x', drawer).focus();
    $('#addf').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target, pn = f.pn.value.trim().toUpperCase();
      if (D.parts.some(function (p) { return p.pn === pn; })) { toast(pn + ' already exists.', true); return; }
      var a = D.assemblies.filter(function (x) { return x.pn === f.asm.value; })[0];
      var p = { id: 'p' + Date.now().toString(36), pn: pn, desc: f.desc.value.trim(), job: a.job, asm: a.pn, qty: Math.max(1, +f.qty.value || 1), stage: +f.stage.value, due: f.due.value, hold: null, moved: Date.now(), notes: [] };
      D.parts.push(p); record(pn + ' added to ' + a.pn);
      closeDrawer(); toast(pn + ' added'); refresh();
    });
  }

  function exportCsv() {
    var rows = [['Part', 'Description', 'Job', 'Assembly', 'Qty', 'Stage', 'Due', 'Status', 'Hold reason']];
    D.parts.slice().sort(byUrgency).forEach(function (p) { rows.push([p.pn, p.desc, p.job, p.asm, p.qty, STATIONS[p.stage], p.due, status(p).l, p.hold ? p.hold.reason : '']); });
    var csv = rows.map(function (r) { return r.map(function (c) { c = String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\n');
    var url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), aEl = document.createElement('a');
    aEl.href = url; aEl.download = 'production-schedule-demo.csv'; document.body.appendChild(aEl); aEl.click(); aEl.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* ---------- events ---------- */
  var tt;
  function toast(msg, err) { var t = $('#toast'); t.textContent = msg; t.className = 'toast on' + (err ? ' err' : ''); clearTimeout(tt); tt = setTimeout(function () { t.className = 'toast'; }, 2600); }

  app.addEventListener('click', function (e) {
    var el = e.target.closest('[data-tab],[data-part],[data-act]'); if (!el || !me) return;
    if (el.dataset.tab) { ui.tab = el.dataset.tab; renderApp(); var tb = $('[data-tab="' + ui.tab + '"]'); if (tb) tb.focus(); return; }
    if (el.dataset.part) return openPart(el.dataset.part);
    var act = el.dataset.act;
    if (act === 'signout') { sessionStorage.removeItem(SKEY); me = null; ui = { tab: 'floor', q: '', job: '', status: '', stage: '' }; render(); }
    else if (act === 'add' && can('addPart')) addPart();
    else if (act === 'export' && can('export')) exportCsv();
    else if (act === 'reset' && can('reset') && confirm('Reset all demo data to the starting state?')) { D = seed(); refresh(); toast('Demo data reset'); }
  });
  app.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-part]')) { e.preventDefault(); openPart(e.target.dataset.part); }
  });
  app.addEventListener('input', function (e) {
    var f = e.target.dataset.f;
    if (f === 'q') {
      ui.q = e.target.value;
      var pos = e.target.selectionStart; renderApp();
      var box = $('[data-f="q"]'); if (box) { box.focus(); box.setSelectionRange(pos, pos); }
    }
  });
  app.addEventListener('change', function (e) {
    var t = e.target;
    if (t.dataset.f && t.dataset.f !== 'q') { ui[t.dataset.f] = t.value; renderApp(); return; }
    if (t.dataset.user != null && can('users')) {
      var u = D.users[+t.dataset.user];
      if (t.dataset.k === 'role') { u.role = t.value; u.station = t.value === 'lead' ? (u.station == null ? 0 : u.station) : null; record(u.name + ' is now ' + ROLES[u.role].label); }
      else { u.station = +t.value; record(u.name + ' assigned to ' + STATIONS[u.station]); }
      refresh(); toast('Saved');
    }
    if (t.id === 'riskDays' && can('settings')) { var rd = Math.min(14, Math.max(1, +t.value || 3)); if (rd === D.settings.riskDays) return; D.settings.riskDays = rd; record('At-risk window set to ' + D.settings.riskDays + ' days'); refresh(); toast('Settings saved'); }
  });
  drawer.addEventListener('click', function (e) {
    if (e.target === drawer) return closeDrawer();
    var el = e.target.closest('button[data-pact]'); if (!el) return;
    if (el.dataset.pact === 'close') return closeDrawer();
    var p = part(drawer.dataset.part); if (p) partAction(el.dataset.pact, p, el);
  });
  drawer.addEventListener('change', function (e) {
    if (e.target.matches('select[data-pact="setStage"]')) { var p = part(drawer.dataset.part); if (p) partAction('setStage', p, e.target); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !drawer.hidden) closeDrawer(); });
  window.addEventListener('storage', function (e) { if (e.key === KEY) { load(); if (me) renderApp(); } });

  load();
  render();
})();
