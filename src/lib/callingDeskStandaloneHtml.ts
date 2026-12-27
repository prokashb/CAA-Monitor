export interface CallingDeskStandaloneConfig {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey?: string;
  deskId: string;
  officeName: string;
  districtName: string;
  portalTitle: string;
  portalReturnUrl?: string;
  portalBaseUrl?: string;
}

function escapeHtmlAttr(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

export function buildCallingDeskStandaloneHtml(config: CallingDeskStandaloneConfig): string {
  const safeTitle = escapeHtmlAttr(`Absentee & Deficiency Calling Desk — ${config.officeName}`);
  const safeOffice = escapeHtmlAttr(config.officeName);
  const safeDistrict = escapeHtmlAttr(config.districtName);
  const safePortalTitle = escapeHtmlAttr(config.portalTitle);
  const configJson = safeJsonForScript({
    projectId: config.projectId,
    firestoreDatabaseId: config.firestoreDatabaseId,
    apiKey: config.apiKey || '',
    deskId: config.deskId,
    officeName: config.officeName,
    districtName: config.districtName,
    portalTitle: config.portalTitle,
    portalReturnUrl: config.portalReturnUrl || '',
    portalBaseUrl: (config.portalBaseUrl || '').replace(/\/+$/, ''),
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <meta name="description" content="Standalone single-page Absentee &amp; Deficiency Calling Desk for ${safeOffice}, ${safeDistrict}." />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    :root {
      --bg: #f8fafc;
      --card: #ffffff;
      --ink: #0f172a;
      --muted: #475569;
      --subtle: #64748b;
      --border: #e2e8f0;
      --border-strong: #cbd5e1;
      --navy: #1e3a8a;
      --navy-dark: #172e6e;
      --emerald: #047857;
      --emerald-dark: #065f46;
      --emerald-bg: #ecfdf5;
      --emerald-border: #a7f3d0;
      --amber: #b45309;
      --amber-solid: #d97706;
      --amber-bg: #fffbeb;
      --amber-border: #fde68a;
      --red: #b91c1c;
      --red-bg: #fef2f2;
      --red-border: #fecaca;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 14px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-variant-numeric: tabular-nums; }
    .header {
      position: sticky;
      top: 0;
      z-index: 20;
      background: var(--card);
      border-bottom: 1px solid var(--border);
      padding: 12px 16px;
    }
    .header-inner {
      max-width: 1280px;
      margin: 0 auto;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .brand h1 {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
      color: var(--ink);
      letter-spacing: -0.01em;
    }
    .brand p {
      margin: 2px 0 0;
      font-size: 12px;
      color: var(--subtle);
    }
    .header-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .container {
      max-width: 1280px;
      margin: 0 auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid var(--border-strong);
      background: #fff;
      color: #334155;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      white-space: nowrap;
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .btn:hover:not(:disabled) { background: #f1f5f9; }
    .btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .btn-primary { background: var(--navy); border-color: var(--navy); color: #fff; }
    .btn-primary:hover:not(:disabled) { background: var(--navy-dark); border-color: var(--navy-dark); }
    .btn-call { background: var(--emerald); border-color: var(--emerald); color: #fff; }
    .btn-call:hover:not(:disabled) { background: var(--emerald-dark); border-color: var(--emerald-dark); }
    .btn-dark { background: #1e293b; border-color: #1e293b; color: #fff; }
    .btn-dark:hover:not(:disabled) { background: #0f172a; }
    .caller-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px solid var(--border);
      font-size: 12px;
    }
    .caller-chip button {
      border: 0;
      background: transparent;
      color: var(--navy);
      font-weight: 600;
      font-size: 12px;
      cursor: pointer;
      padding: 0 2px;
      text-decoration: underline;
    }
    .status-dot {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 600;
      padding: 5px 9px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: #f8fafc;
      color: var(--muted);
    }
    .status-dot.ok { background: var(--emerald-bg); border-color: var(--emerald-border); color: var(--emerald); }
    .status-dot.err { background: var(--red-bg); border-color: var(--red-border); color: var(--red); }
    .gate-card {
      max-width: 520px;
      width: 100%;
      margin: 12px auto;
      padding: 24px;
    }
    .gate-title { margin: 0 0 6px; font-size: 17px; font-weight: 700; }
    .gate-desc { margin: 0 0 16px; font-size: 13px; color: var(--muted); }
    .field-label { display: block; font-size: 12px; font-weight: 600; color: #334155; margin-bottom: 6px; }
    .input, .select {
      width: 100%;
      padding: 9px 12px;
      border: 1px solid var(--border-strong);
      border-radius: 8px;
      background: #fff;
      color: var(--ink);
      font-size: 13px;
      outline: none;
    }
    .input:focus, .select:focus { border-color: var(--navy); box-shadow: 0 0 0 2px rgba(30, 58, 138, 0.12); }
    .pool-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      margin: 16px 0;
      padding-top: 14px;
      border-top: 1px solid var(--border);
      text-align: center;
    }
    .pool-box { background: #f8fafc; border-radius: 8px; padding: 10px 8px; }
    .pool-box .lbl { font-size: 11px; color: var(--subtle); }
    .pool-box .val { font-size: 18px; font-weight: 700; margin-top: 2px; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
    }
    .kpi {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 12px 14px;
    }
    .kpi .lbl { font-size: 11px; font-weight: 600; color: var(--subtle); }
    .kpi .val { font-size: 22px; font-weight: 700; margin-top: 2px; }
    .kpi .sub { font-size: 11px; color: var(--subtle); }
    .banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 11px 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      font-size: 12px;
    }
    .banner.success { background: var(--emerald-bg); border-color: var(--emerald-border); color: #064e3b; }
    .banner.error { background: var(--red-bg); border-color: var(--red-border); color: #7f1d1d; }
    .banner button { border: 0; background: transparent; color: inherit; font-weight: 700; cursor: pointer; text-decoration: underline; flex-shrink: 0; }
    .cat-bar { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
    .filter-row {
      display: grid;
      grid-template-columns: 1.6fr 1fr;
      gap: 10px;
      align-items: center;
    }
    .list-card { padding: 0; overflow: hidden; }
    .list-head {
      padding: 10px 14px;
      background: #f8fafc;
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      color: var(--muted);
    }
    .pager { display: flex; align-items: center; gap: 8px; }
    .row {
      padding: 13px 14px;
      border-bottom: 1px solid var(--border);
    }
    .row:last-child { border-bottom: 0; }
    .row.expanded { background: #f8fafc; }
    .row-main {
      display: grid;
      grid-template-columns: minmax(0, 1.8fr) minmax(130px, 0.9fr) minmax(160px, 1.2fr) auto;
      gap: 10px;
      align-items: center;
    }
    .app-name { font-size: 14px; font-weight: 700; color: var(--ink); word-break: break-word; }
    .app-idx { font-size: 11px; color: #94a3b8; margin-right: 6px; }
    .app-cat { font-size: 11px; color: var(--subtle); margin-top: 2px; }
    .phone { font-size: 14px; font-weight: 700; color: var(--ink); }
    .st-pending { color: var(--subtle); font-weight: 600; font-size: 12px; }
    .st-attended { color: var(--emerald); font-weight: 700; font-size: 12px; }
    .st-next { color: var(--amber); font-weight: 700; font-size: 12px; }
    .st-nr { color: var(--red); font-weight: 700; font-size: 12px; }
    .log-meta { font-size: 11px; color: var(--subtle); margin-top: 2px; word-break: break-word; }
    .row-actions { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; }
    .drawer {
      margin-top: 12px;
      padding-top: 12px;
      border-top: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .drawer-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 12px;
    }
    .outcome-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    .outcome-btn {
      padding: 9px 10px;
      border-radius: 8px;
      border: 1px solid var(--border-strong);
      background: #fff;
      color: #334155;
      font-size: 12px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
    }
    .outcome-btn.active-attended { background: var(--emerald); border-color: var(--emerald); color: #fff; }
    .outcome-btn.active-not_received { background: var(--red); border-color: var(--red); color: #fff; }
    .outcome-btn.active-will_attend_next_day { background: var(--amber-solid); border-color: var(--amber-solid); color: #fff; }
    .save-row { display: flex; gap: 8px; }
    .save-row .input { flex: 1; }
    .empty { padding: 34px 16px; text-align: center; color: var(--muted); }
    .empty strong { display: block; color: var(--ink); font-size: 14px; margin-bottom: 6px; }
    .err-text { color: var(--red); font-size: 12px; margin-top: 6px; }
    .footer {
      max-width: 1280px;
      margin: 0 auto;
      padding: 8px 16px 24px;
      font-size: 11px;
      color: var(--subtle);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
    }
    @media (max-width: 860px) {
      .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .row-main { grid-template-columns: 1fr; gap: 8px; }
      .filter-row { grid-template-columns: 1fr; }
      .outcome-grid { grid-template-columns: 1fr; }
      .save-row { flex-direction: column; }
      .row-actions { flex-wrap: wrap; }
    }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <header class="header">
    <div class="header-inner">
      <div class="brand">
        <h1>Absentee &amp; Deficiency Calling Desk</h1>
        <p>${safeOffice} · ${safeDistrict} · No Password Required</p>
      </div>
      <div class="header-actions">
        <span id="connStatus" class="status-dot">Loading...</span>
        <span id="callerChip" class="caller-chip hidden">
          <span>Caller:</span>
          <strong id="callerChipName"></strong>
          <button type="button" id="changeCallerBtn">Change</button>
        </span>
        <button type="button" id="refreshBtn" class="btn">Refresh List</button>
        <a id="portalBackLink" class="btn hidden" href="#">Back to Portal</a>
      </div>
    </div>
  </header>

  <main class="container">
    <div id="banner" class="banner hidden" role="status" aria-live="polite">
      <span id="bannerText"></span>
      <button type="button" id="bannerDismiss">Dismiss</button>
    </div>

    <section id="callerGate" class="card gate-card hidden">
      <h2 class="gate-title">Enter Your Name to Start Calling</h2>
      <p class="gate-desc">
        No login or password is required. Every call status and remark is saved directly to the
        official live database under your name for the Absentee Calling Report.
      </p>
      <form id="callerForm">
        <label class="field-label" for="callerNameInput">Caller Full Name *</label>
        <input id="callerNameInput" class="input" type="text" required minlength="2" maxlength="120" placeholder="e.g. Subhajit Das / Moumita Roy" autocomplete="name" />
        <div id="callerError" class="err-text hidden"></div>
        <div class="pool-grid">
          <div class="pool-box"><div class="lbl">Absentee</div><div id="gateAbsentee" class="val mono">0</div></div>
          <div class="pool-box"><div class="lbl">Def. (Before)</div><div id="gateDefBefore" class="val mono">0</div></div>
          <div class="pool-box"><div class="lbl">Def. (After)</div><div id="gateDefAfter" class="val mono">0</div></div>
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;padding:11px 14px;font-size:13px;">
          Start Calling Session
        </button>
      </form>
    </section>

    <section id="deskWorkspace" class="hidden" style="display:flex;flex-direction:column;gap:14px;">
      <div class="kpi-grid">
        <div class="kpi"><div class="lbl">Pending Calls</div><div id="kpiPending" class="val mono">0</div><div id="kpiTotalSub" class="sub">Out of 0 eligible</div></div>
        <div class="kpi"><div class="lbl">Marked Attended</div><div id="kpiAttended" class="val mono" style="color:var(--emerald);">0</div><div class="sub">Confirmed present</div></div>
        <div class="kpi"><div class="lbl">Will Attend Next Day</div><div id="kpiNextDay" class="val mono" style="color:var(--amber);">0</div><div class="sub">Scheduled follow-up</div></div>
        <div class="kpi"><div class="lbl">Not Received</div><div id="kpiNotReceived" class="val mono" style="color:var(--red);">0</div><div class="sub">Needs retry call</div></div>
      </div>

      <div class="card">
        <div id="catBar" class="cat-bar"></div>
        <div class="filter-row">
          <input id="searchInput" class="input" type="search" placeholder="Search by Application No, Applicant Name, or Contact No..." />
          <select id="statusSelect" class="select" aria-label="Filter by call status">
            <option value="pending">Pending Call</option>
            <option value="not_received">Not Received</option>
            <option value="will_attend_next_day">Will be attend on next day</option>
            <option value="attended">Marked Attended</option>
            <option value="all">All Statuses</option>
          </select>
        </div>
      </div>

      <div class="card list-card">
        <div class="list-head">
          <span id="rangeLabel">Loading applicants...</span>
          <div id="pager" class="pager hidden">
            <button type="button" id="prevPageBtn" class="btn">Prev</button>
            <span id="pageLabel" class="mono">Page 1 / 1</span>
            <button type="button" id="nextPageBtn" class="btn">Next</button>
          </div>
        </div>
        <div id="listContainer"></div>
      </div>
    </section>
  </main>

  <footer class="footer">
    <span>${safePortalTitle} · Standalone Single-Page Calling Desk</span>
    <span id="lastLoadedText">Not loaded yet</span>
  </footer>

  <script>
  (function () {
    'use strict';

    var CONFIG = ${configJson};
    var CALLER_KEY = 'caa_active_caller_name_v1';
    var PAGE_SIZE = 50;
    var BASE_URL =
      'https://firestore.googleapis.com/v1/projects/' +
      encodeURIComponent(CONFIG.projectId) +
      '/databases/' +
      encodeURIComponent(CONFIG.firestoreDatabaseId) +
      '/documents';
    var DESK_PARENT = BASE_URL + '/desks/' + encodeURIComponent(CONFIG.deskId);

    var CATS = [
      { id: 'rescheduled_normal', label: 'Absentee Applicant (Rescheduled Normal)', shortLabel: 'Absentee', prio: 0 },
      { id: 'deficiency_before_verification', label: 'Deficiency Before Verification', shortLabel: 'Deficiency (Before)', prio: 1 },
      { id: 'deficiency_after_verification', label: 'Deficiency After Verification', shortLabel: 'Deficiency (After)', prio: 2 }
    ];
    var OUTCOMES = [
      { id: 'attended', label: 'Attended' },
      { id: 'not_received', label: 'Not Received' },
      { id: 'will_attend_next_day', label: 'Will be attend on next day' }
    ];
    var VALID_CAT = { rescheduled_normal: 1, deficiency_before_verification: 1, deficiency_after_verification: 1 };
    var VALID_OUT = { attended: 1, not_received: 1, will_attend_next_day: 1 };

    var state = {
      callerName: readStoredCaller(),
      queueItems: [],
      logs: [],
      loaded: false,
      loading: false,
      loadError: '',
      categoryFilter: 'all',
      statusFilter: 'pending',
      searchQuery: '',
      page: 1,
      expandedKey: null,
      selectedOutcome: 'will_attend_next_day',
      remarksDraft: '',
      savingKey: null,
      lastLoadedAt: null
    };

    var el = {
      connStatus: document.getElementById('connStatus'),
      callerChip: document.getElementById('callerChip'),
      callerChipName: document.getElementById('callerChipName'),
      changeCallerBtn: document.getElementById('changeCallerBtn'),
      refreshBtn: document.getElementById('refreshBtn'),
      portalBackLink: document.getElementById('portalBackLink'),
      banner: document.getElementById('banner'),
      bannerText: document.getElementById('bannerText'),
      bannerDismiss: document.getElementById('bannerDismiss'),
      callerGate: document.getElementById('callerGate'),
      callerForm: document.getElementById('callerForm'),
      callerNameInput: document.getElementById('callerNameInput'),
      callerError: document.getElementById('callerError'),
      gateAbsentee: document.getElementById('gateAbsentee'),
      gateDefBefore: document.getElementById('gateDefBefore'),
      gateDefAfter: document.getElementById('gateDefAfter'),
      deskWorkspace: document.getElementById('deskWorkspace'),
      kpiPending: document.getElementById('kpiPending'),
      kpiTotalSub: document.getElementById('kpiTotalSub'),
      kpiAttended: document.getElementById('kpiAttended'),
      kpiNextDay: document.getElementById('kpiNextDay'),
      kpiNotReceived: document.getElementById('kpiNotReceived'),
      catBar: document.getElementById('catBar'),
      searchInput: document.getElementById('searchInput'),
      statusSelect: document.getElementById('statusSelect'),
      rangeLabel: document.getElementById('rangeLabel'),
      pager: document.getElementById('pager'),
      prevPageBtn: document.getElementById('prevPageBtn'),
      nextPageBtn: document.getElementById('nextPageBtn'),
      pageLabel: document.getElementById('pageLabel'),
      listContainer: document.getElementById('listContainer'),
      lastLoadedText: document.getElementById('lastLoadedText')
    };

    if (CONFIG.portalReturnUrl) {
      el.portalBackLink.href = CONFIG.portalReturnUrl;
      el.portalBackLink.classList.remove('hidden');
    }

    function readStoredCaller() {
      try {
        var s = localStorage.getItem(CALLER_KEY) || sessionStorage.getItem(CALLER_KEY) || '';
        s = s.trim();
        return s.length >= 2 ? s.slice(0, 120) : '';
      } catch (_e) {
        return '';
      }
    }

    function saveStoredCaller(name) {
      try { localStorage.setItem(CALLER_KEY, name); } catch (_e) {}
      try { sessionStorage.setItem(CALLER_KEY, name); } catch (_e) {}
    }

    function cleanStr(val, maxLen) {
      if (typeof val !== 'string') return '';
      return val.replace(/[\\u0000-\\u001f\\u007f]/g, ' ').trim().slice(0, maxLen);
    }

    function getTodayIsoDate() {
      var now = new Date();
      var y = String(now.getFullYear());
      var m = String(now.getMonth() + 1).padStart(2, '0');
      var d = String(now.getDate()).padStart(2, '0');
      return y + '-' + m + '-' + d;
    }

    function sanitizePhoneForTel(raw) {
      if (!raw) return '';
      var first = String(raw).split(/[,/;|\\n]+/)[0] || String(raw);
      var cleaned = first.replace(/[^\\d+]/g, '');
      return cleaned.length >= 6 ? cleaned : '';
    }

    function catLabel(cat) {
      for (var i = 0; i < CATS.length; i++) {
        if (CATS[i].id === cat) return CATS[i].label;
      }
      return 'Absentee Applicant';
    }

    function catShort(cat) {
      for (var i = 0; i < CATS.length; i++) {
        if (CATS[i].id === cat) return CATS[i].shortLabel;
      }
      return 'Absentee';
    }

    function catPrio(cat) {
      for (var i = 0; i < CATS.length; i++) {
        if (CATS[i].id === cat) return CATS[i].prio;
      }
      return 9;
    }

    function outLabel(out) {
      for (var i = 0; i < OUTCOMES.length; i++) {
        if (OUTCOMES[i].id === out) return OUTCOMES[i].label;
      }
      return 'Pending Call';
    }

    function formatTs(iso) {
      if (!iso) return '—';
      var dt = new Date(iso);
      if (isNaN(dt.getTime())) return String(iso);
      try {
        return dt.toLocaleString('en-IN', {
          day: '2-digit', month: 'short', year: 'numeric',
          hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
        });
      } catch (_e) {
        return dt.toLocaleString();
      }
    }

    function fmtNum(n) {
      try { return Number(n || 0).toLocaleString('en-IN'); } catch (_e) { return String(n || 0); }
    }

    function makeSafeId(prefix) {
      var rand = '';
      if (window.crypto && window.crypto.getRandomValues) {
        var bytes = new Uint8Array(6);
        window.crypto.getRandomValues(bytes);
        for (var i = 0; i < bytes.length; i++) {
          rand += bytes[i].toString(16).padStart(2, '0');
        }
      } else {
        rand = Math.random().toString(36).slice(2, 12);
      }
      return prefix + '_' + Date.now().toString(36) + '_' + rand;
    }

    function showBanner(type, message) {
      el.banner.className = 'banner ' + (type === 'error' ? 'error' : 'success');
      el.bannerText.textContent = message;
    }

    function hideBanner() {
      el.banner.className = 'banner hidden';
      el.bannerText.textContent = '';
    }

    function strField(fields, key) {
      var v = fields && fields[key];
      return v && typeof v.stringValue === 'string' ? v.stringValue : '';
    }

    function intField(fields, key) {
      var v = fields && fields[key];
      if (!v) return 0;
      var n = Number(v.integerValue !== undefined ? v.integerValue : v.doubleValue);
      return isFinite(n) ? Math.trunc(n) : 0;
    }

    function boolField(fields, key) {
      var v = fields && fields[key];
      return Boolean(v && v.booleanValue);
    }

    var API_KEY_QS = CONFIG.apiKey ? '?key=' + encodeURIComponent(CONFIG.apiKey) : '';

    function getApiCandidates(pathSuffix) {
      var list = [];
      try {
        if (location && (location.protocol === 'http:' || location.protocol === 'https:')) {
          list.push(pathSuffix);
        }
      } catch (_e) {}
      if (CONFIG.portalBaseUrl) {
        var abs = CONFIG.portalBaseUrl + pathSuffix;
        try {
          if (!location || !location.origin || location.origin === 'null' || CONFIG.portalBaseUrl !== location.origin) {
            list.push(abs);
          }
        } catch (_e) {
          list.push(abs);
        }
      }
      return list;
    }

    async function fetchWithTimeout(url, options, timeoutMs) {
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 20000) : null;
      try {
        var opts = Object.assign({}, options || {});
        if (ctrl) opts.signal = ctrl.signal;
        return await fetch(url, opts);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    async function runQuery(structuredQuery) {
      var res = await fetchWithTimeout(DESK_PARENT + ':runQuery' + API_KEY_QS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery: structuredQuery })
      }, 20000);
      var data = await res.json().catch(function () { return null; });
      if (!res.ok) {
        var msg = 'Database request failed (' + res.status + ')';
        if (data && data.error && data.error.message) msg = data.error.message;
        else if (Array.isArray(data) && data[0] && data[0].error && data[0].error.message) msg = data[0].error.message;
        throw new Error(msg);
      }
      return Array.isArray(data) ? data : [];
    }

    function parseFirestoreLoadResults(results) {
      var chunks = [];
      for (var i = 0; i < results[0].length; i++) {
        var docObj = results[0][i] && results[0][i].document;
        if (!docObj || !docObj.fields) continue;
        var vals =
          docObj.fields.items &&
          docObj.fields.items.arrayValue &&
          Array.isArray(docObj.fields.items.arrayValue.values)
            ? docObj.fields.items.arrayValue.values
            : [];
        var parsedItems = [];
        for (var j = 0; j < vals.length; j++) {
          var rf = vals[j] && vals[j].mapValue && vals[j].mapValue.fields;
          if (!rf) continue;
          var appId = cleanStr(strField(rf, 'appId'), 60);
          if (!appId) continue;
          var rawCat = strField(rf, 'category');
          var rawAtt = strField(rf, 'attendance');
          parsedItems.push({
            appId: appId,
            iasOfficer: strField(rf, 'iasOfficer') === 'saksham' ? 'saksham' : 'suboor',
            name: cleanStr(strField(rf, 'name'), 120) || 'Unnamed Applicant',
            mobileNo: cleanStr(strField(rf, 'mobileNo'), 30),
            category: VALID_CAT[rawCat] ? rawCat : 'rescheduled_normal',
            attendance: rawAtt === 'Attended' || rawAtt === 'Absent' ? rawAtt : 'Unknown'
          });
        }
        chunks.push({
          chunkIndex: intField(docObj.fields, 'chunkIndex'),
          items: parsedItems
        });
      }
      chunks.sort(function (a, b) { return a.chunkIndex - b.chunkIndex; });
      var flatItems = [];
      for (var c = 0; c < chunks.length; c++) {
        for (var k = 0; k < chunks[c].items.length; k++) {
          flatItems.push(chunks[c].items[k]);
        }
      }
      flatItems.sort(function (a, b) {
        var pDiff = catPrio(a.category) - catPrio(b.category);
        return pDiff !== 0 ? pDiff : a.name.localeCompare(b.name);
      });

      var logs = [];
      for (var m = 0; m < results[1].length; m++) {
        var ldoc = results[1][m] && results[1][m].document;
        if (!ldoc || !ldoc.fields) continue;
        var lf = ldoc.fields;
        var parts = String(ldoc.name || '').split('/');
        var logId = parts[parts.length - 1] || makeSafeId('call');
        var lcat = strField(lf, 'category');
        var lout = strField(lf, 'callOutcome');
        var createdTs = lf.createdAt && lf.createdAt.timestampValue ? lf.createdAt.timestampValue : '';
        logs.push({
          id: logId,
          deskId: cleanStr(strField(lf, 'deskId'), 64) || CONFIG.deskId,
          appId: cleanStr(strField(lf, 'appId'), 60),
          iasOfficer: strField(lf, 'iasOfficer') === 'saksham' ? 'saksham' : 'suboor',
          applicantName: cleanStr(strField(lf, 'applicantName'), 120) || 'Applicant',
          mobileNo: cleanStr(strField(lf, 'mobileNo'), 30),
          category: VALID_CAT[lcat] ? lcat : 'rescheduled_normal',
          callOutcome: VALID_OUT[lout] ? lout : 'not_received',
          remarks: cleanStr(strField(lf, 'remarks'), 500),
          callerName: cleanStr(strField(lf, 'callerName'), 120) || 'Caller',
          callDate: cleanStr(strField(lf, 'callDate'), 20) || getTodayIsoDate(),
          calledAtIso: cleanStr(strField(lf, 'calledAtIso'), 40) || createdTs || new Date().toISOString(),
          syncedToRegistry: boolField(lf, 'syncedToRegistry')
        });
      }
      return { queueItems: flatItems, logs: logs };
    }

    async function loadData(isManualRefresh) {
      if (state.loading) return;
      state.loading = true;
      state.loadError = '';
      el.refreshBtn.disabled = true;
      el.refreshBtn.textContent = 'Refreshing...';
      el.connStatus.className = 'status-dot';
      el.connStatus.textContent = 'Syncing...';

      var errors = [];
      var loadedPayload = null;

      // 1. Try same-origin / portal server proxy first (avoids CORS, ad-blockers, CSP & WebView fetch failures)
      var suffix = isManualRefresh ? '/api/calling-desk/data?fresh=1' : '/api/calling-desk/data';
      var candidates = getApiCandidates(suffix);
      for (var ci = 0; ci < candidates.length; ci++) {
        try {
          var apiRes = await fetchWithTimeout(candidates[ci], { method: 'GET', cache: 'no-store' }, 20000);
          var apiData = await apiRes.json().catch(function () { return null; });
          if (apiRes.ok && apiData && apiData.ok && Array.isArray(apiData.queueItems) && Array.isArray(apiData.logs)) {
            loadedPayload = { queueItems: apiData.queueItems, logs: apiData.logs };
            break;
          }
          var apiErr = (apiData && apiData.error) ? apiData.error : ('HTTP ' + apiRes.status);
          errors.push('Portal API: ' + apiErr);
        } catch (e) {
          errors.push('Portal API: ' + (e && e.message ? e.message : 'Network error'));
        }
      }

      // 2. Fallback to direct Firestore REST API (e.g. if opened as a local offline file)
      if (!loadedPayload) {
        try {
          var results = await Promise.all([
            runQuery({
              from: [{ collectionId: 'callingQueueChunks' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'deskId' },
                  op: 'EQUAL',
                  value: { stringValue: CONFIG.deskId }
                }
              },
              limit: 500
            }),
            runQuery({
              from: [{ collectionId: 'callingLogs' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'deskId' },
                  op: 'EQUAL',
                  value: { stringValue: CONFIG.deskId }
                }
              },
              orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
              limit: 1000
            })
          ]);
          loadedPayload = parseFirestoreLoadResults(results);
        } catch (e) {
          errors.push('Direct DB: ' + (e && e.message ? e.message : 'Network error'));
        }
      }

      if (loadedPayload) {
        state.queueItems = loadedPayload.queueItems;
        state.logs = loadedPayload.logs;
        state.loaded = true;
        state.lastLoadedAt = new Date();
        el.connStatus.className = 'status-dot ok';
        el.connStatus.textContent = 'Live · ' + fmtNum(loadedPayload.queueItems.length) + ' queued';
        el.lastLoadedText.textContent = 'Last synced: ' + formatTs(state.lastLoadedAt.toISOString());
        hideBanner();
      } else {
        var joined = errors.join(' | ') || 'Unable to connect to live calling database.';
        var isQuota = joined.toLowerCase().indexOf('quota') >= 0 || joined.toLowerCase().indexOf('resource') >= 0;
        var friendly = isQuota
          ? 'Firestore daily free-tier quota limit reached. Please try again after midnight Pacific time.'
          : 'Unable to load calling list (' + joined + '). Check your internet connection or click Refresh List.';
        state.loadError = friendly;
        state.loaded = true;
        el.connStatus.className = 'status-dot err';
        el.connStatus.textContent = 'Sync Error';
        showBanner('error', friendly);
      }

      state.loading = false;
      el.refreshBtn.disabled = false;
      el.refreshBtn.textContent = 'Refresh List';
      render();
    }

    async function submitCallLog(item, rowKey, outcome, remarks) {
      if (!state.callerName || state.callerName.length < 2) {
        showBanner('error', 'Enter your caller name before saving call updates.');
        return;
      }
      var appId = cleanStr(item.appId, 60);
      if (!appId) {
        showBanner('error', 'Application reference is missing for this record.');
        return;
      }
      var safeOutcome = VALID_OUT[outcome] ? outcome : 'not_received';
      var safeCat = VALID_CAT[item.category] ? item.category : 'rescheduled_normal';
      var safeOfficer = item.iasOfficer === 'saksham' ? 'saksham' : 'suboor';
      var safeName = cleanStr(item.name, 120) || 'Applicant';
      var safeMobile = cleanStr(item.mobileNo, 30);
      var safeRemarks = cleanStr(remarks, 500);
      var safeCaller = cleanStr(state.callerName, 120);
      var callDate = getTodayIsoDate();
      var calledAtIso = new Date().toISOString();
      var logId = makeSafeId('call');
      var docPath =
        'projects/' +
        CONFIG.projectId +
        '/databases/' +
        CONFIG.firestoreDatabaseId +
        '/documents/desks/' +
        CONFIG.deskId +
        '/callingLogs/' +
        logId;

      state.savingKey = rowKey;
      hideBanner();
      render();

      var savedRecord = null;
      var saveErrors = [];

      // 1. Try same-origin / portal server proxy first
      var postCandidates = getApiCandidates('/api/calling-desk/log');
      for (var pi = 0; pi < postCandidates.length; pi++) {
        try {
          var apiRes = await fetchWithTimeout(postCandidates[pi], {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              appId: appId,
              iasOfficer: safeOfficer,
              applicantName: safeName,
              mobileNo: safeMobile,
              category: safeCat,
              callOutcome: safeOutcome,
              remarks: safeRemarks,
              callerName: safeCaller,
              callDate: callDate
            })
          }, 20000);
          var apiBody = await apiRes.json().catch(function () { return null; });
          if (apiRes.ok && apiBody && apiBody.ok && apiBody.log) {
            savedRecord = apiBody.log;
            break;
          }
          var apiErrMsg = (apiBody && apiBody.error) ? apiBody.error : ('HTTP ' + apiRes.status);
          saveErrors.push('Portal API: ' + apiErrMsg);
          if (apiRes.status === 400 || apiRes.status === 429) {
            // Do not bypass validation or quota error via fallback
            break;
          }
        } catch (e) {
          saveErrors.push('Portal API: ' + (e && e.message ? e.message : 'Network error'));
        }
      }

      // 2. Fallback to direct Firestore REST commit if proxy unreachable
      var blockedByValidationOrQuota = saveErrors.some(function (m) {
        var lm = m.toLowerCase();
        return lm.indexOf('http 400') >= 0 || lm.indexOf('quota') >= 0 || lm.indexOf('resource') >= 0 || lm.indexOf('429') >= 0;
      });
      if (!savedRecord && !blockedByValidationOrQuota) {
        try {
          var res = await fetchWithTimeout(BASE_URL + ':commit' + API_KEY_QS, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              writes: [
                {
                  currentDocument: { exists: false },
                  update: {
                    name: docPath,
                    fields: {
                      deskId: { stringValue: CONFIG.deskId },
                      appId: { stringValue: appId },
                      iasOfficer: { stringValue: safeOfficer },
                      applicantName: { stringValue: safeName },
                      mobileNo: { stringValue: safeMobile },
                      category: { stringValue: safeCat },
                      callOutcome: { stringValue: safeOutcome },
                      remarks: { stringValue: safeRemarks },
                      callerName: { stringValue: safeCaller },
                      callDate: { stringValue: callDate },
                      calledAtIso: { stringValue: calledAtIso },
                      syncedToRegistry: { booleanValue: false }
                    }
                  },
                  updateTransforms: [
                    { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                    { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }
                  ]
                }
              ]
            })
          }, 20000);

          var body = await res.json().catch(function () { return null; });
          if (!res.ok) {
            var errMsg = 'Unable to save call status (' + res.status + ').';
            if (body && body.error && body.error.message) errMsg = body.error.message;
            throw new Error(errMsg);
          }
          savedRecord = {
            id: logId,
            deskId: CONFIG.deskId,
            appId: appId,
            iasOfficer: safeOfficer,
            applicantName: safeName,
            mobileNo: safeMobile,
            category: safeCat,
            callOutcome: safeOutcome,
            remarks: safeRemarks,
            callerName: safeCaller,
            callDate: callDate,
            calledAtIso: calledAtIso,
            syncedToRegistry: false
          };
        } catch (err) {
          saveErrors.push('Direct DB: ' + (err && err.message ? err.message : 'Network error'));
        }
      }

      if (savedRecord) {
        state.logs.unshift(savedRecord);
        state.expandedKey = null;
        state.remarksDraft = '';
        showBanner(
          'success',
          'Updated ' + safeName + ' as "' + outLabel(safeOutcome) + '" (Caller: ' + safeCaller + ') — Saved to live database and queued for registry sync.'
        );
      } else {
        var joinedSaveErr = saveErrors.join(' | ') || 'Unable to save call status. Please try again.';
        if (joinedSaveErr.toLowerCase().indexOf('quota') >= 0 || joinedSaveErr.toLowerCase().indexOf('resource') >= 0) {
          showBanner('error', 'Daily Firestore free-tier write quota limit reached. Quota resets at midnight Pacific time.');
        } else {
          showBanner('error', joinedSaveErr);
        }
      }
      state.savingKey = null;
      render();
    }

    function computeModel() {
      var latestMap = Object.create(null);
      var asc = state.logs.slice().sort(function (a, b) {
        return String(a.calledAtIso).localeCompare(String(b.calledAtIso));
      });
      for (var i = 0; i < asc.length; i++) {
        var l = asc[i];
        var lk = l.iasOfficer + ':' + String(l.appId || '').trim().toLowerCase();
        latestMap[lk] = l;
      }

      var enriched = [];
      var counts = { total: 0, absentee: 0, defBefore: 0, defAfter: 0, pending: 0, attended: 0, nextDay: 0, notReceived: 0 };
      for (var j = 0; j < state.queueItems.length; j++) {
        var item = state.queueItems[j];
        var key = item.iasOfficer + ':' + String(item.appId || '').trim().toLowerCase();
        var latestLog = latestMap[key] || null;
        var eff = latestLog ? latestLog.callOutcome : (item.attendance === 'Attended' ? 'attended' : 'pending');

        counts.total += 1;
        if (item.category === 'rescheduled_normal') counts.absentee += 1;
        else if (item.category === 'deficiency_before_verification') counts.defBefore += 1;
        else if (item.category === 'deficiency_after_verification') counts.defAfter += 1;

        if (eff === 'attended') counts.attended += 1;
        else if (eff === 'will_attend_next_day') counts.nextDay += 1;
        else if (eff === 'not_received') counts.notReceived += 1;
        else counts.pending += 1;

        enriched.push({ key: key, item: item, latestLog: latestLog, effectiveStatus: eff });
      }

      var q = state.searchQuery.trim().toLowerCase();
      var qCompact = q.replace(/[\\s\\-_/]+/g, '');
      var filtered = enriched.filter(function (row) {
        if (state.categoryFilter !== 'all' && row.item.category !== state.categoryFilter) return false;
        if (state.statusFilter !== 'all' && row.effectiveStatus !== state.statusFilter) return false;
        if (q) {
          var aid = String(row.item.appId || '').toLowerCase();
          var aidMatch =
            aid.indexOf(q) >= 0 ||
            (qCompact.length > 0 && aid.replace(/[\\s\\-_/]+/g, '').indexOf(qCompact) >= 0);
          var nm = String(row.item.name || '').toLowerCase().indexOf(q) >= 0;
          var phRaw = String(row.item.mobileNo || '').toLowerCase();
          var ph =
            phRaw.indexOf(q) >= 0 ||
            (qCompact.length > 0 && phRaw.replace(/[\\s\\-_/]+/g, '').indexOf(qCompact) >= 0);
          var ct = catLabel(row.item.category).toLowerCase().indexOf(q) >= 0;
          if (!aidMatch && !nm && !ph && !ct) return false;
        }
        return true;
      });

      return { counts: counts, filtered: filtered };
    }

    function openDrawer(key, latestLog) {
      state.expandedKey = key;
      state.selectedOutcome = latestLog ? latestLog.callOutcome : 'will_attend_next_day';
      state.remarksDraft = latestLog ? latestLog.remarks : '';
      hideBanner();
      render();
    }

    function render() {
      var model = computeModel();
      var counts = model.counts;
      var filtered = model.filtered;

      el.gateAbsentee.textContent = fmtNum(counts.absentee);
      el.gateDefBefore.textContent = fmtNum(counts.defBefore);
      el.gateDefAfter.textContent = fmtNum(counts.defAfter);

      if (!state.callerName) {
        el.callerChip.classList.add('hidden');
        el.callerGate.classList.remove('hidden');
        el.deskWorkspace.classList.add('hidden');
        return;
      }

      el.callerChipName.textContent = state.callerName;
      el.callerChip.classList.remove('hidden');
      el.callerGate.classList.add('hidden');
      el.deskWorkspace.classList.remove('hidden');

      el.kpiPending.textContent = fmtNum(counts.pending);
      el.kpiTotalSub.textContent = 'Out of ' + fmtNum(counts.total) + ' eligible';
      el.kpiAttended.textContent = fmtNum(counts.attended);
      el.kpiNextDay.textContent = fmtNum(counts.nextDay);
      el.kpiNotReceived.textContent = fmtNum(counts.notReceived);

      // Update status dropdown counts
      var opts = el.statusSelect.options;
      opts[0].text = 'Pending Call (' + counts.pending + ')';
      opts[1].text = 'Not Received (' + counts.notReceived + ')';
      opts[2].text = 'Will be attend on next day (' + counts.nextDay + ')';
      opts[3].text = 'Marked Attended (' + counts.attended + ')';
      opts[4].text = 'All Statuses (' + counts.total + ')';
      el.statusSelect.value = state.statusFilter;

      // Category filter buttons
      el.catBar.textContent = '';
      var catDefs = [{ id: 'all', label: 'All Categories (' + fmtNum(counts.total) + ')' }];
      for (var i = 0; i < CATS.length; i++) {
        var cnt = CATS[i].id === 'rescheduled_normal'
          ? counts.absentee
          : CATS[i].id === 'deficiency_before_verification'
          ? counts.defBefore
          : counts.defAfter;
        catDefs.push({ id: CATS[i].id, label: CATS[i].shortLabel + ' (' + fmtNum(cnt) + ')' });
      }
      catDefs.forEach(function (cd) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn' + (state.categoryFilter === cd.id ? ' btn-primary' : '');
        b.textContent = cd.label;
        b.addEventListener('click', function () {
          state.categoryFilter = cd.id;
          state.page = 1;
          render();
        });
        el.catBar.appendChild(b);
      });

      var totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
      if (state.page > totalPages) state.page = totalPages;
      var start = (state.page - 1) * PAGE_SIZE;
      var slice = filtered.slice(start, start + PAGE_SIZE);

      el.rangeLabel.textContent = filtered.length === 0
        ? 'Showing 0 of 0 applicants'
        : 'Showing ' + (start + 1) + '–' + Math.min(start + PAGE_SIZE, filtered.length) + ' of ' + filtered.length + ' applicants';

      if (totalPages > 1) {
        el.pager.classList.remove('hidden');
        el.pageLabel.textContent = 'Page ' + state.page + ' / ' + totalPages;
        el.prevPageBtn.disabled = state.page <= 1;
        el.nextPageBtn.disabled = state.page >= totalPages;
      } else {
        el.pager.classList.add('hidden');
      }

      el.listContainer.textContent = '';

      if (!state.loaded) {
        var loadingDiv = document.createElement('div');
        loadingDiv.className = 'empty';
        loadingDiv.textContent = 'Loading Absentee & Deficiency calling list...';
        el.listContainer.appendChild(loadingDiv);
        return;
      }

      if (state.loadError && state.queueItems.length === 0) {
        var errDiv = document.createElement('div');
        errDiv.className = 'empty';
        var errTitle = document.createElement('strong');
        errTitle.textContent = 'Unable to load calling list';
        var errP = document.createElement('p');
        errP.textContent = state.loadError;
        var retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn btn-primary';
        retryBtn.textContent = 'Retry';
        retryBtn.addEventListener('click', function () { loadData(); });
        errDiv.appendChild(errTitle);
        errDiv.appendChild(errP);
        errDiv.appendChild(retryBtn);
        el.listContainer.appendChild(errDiv);
        return;
      }

      if (slice.length === 0) {
        var emp = document.createElement('div');
        emp.className = 'empty';
        var empT = document.createElement('strong');
        empT.textContent = state.queueItems.length === 0
          ? 'No Absentee or Deficiency applicants are currently loaded.'
          : 'No applicants match the selected filters.';
        var empP = document.createElement('div');
        empP.textContent = state.queueItems.length === 0
          ? 'Once Desk Admin or a DEO publishes the Absentee or Deficiency sheets, they will appear here.'
          : 'Try switching Call Status to "All Statuses" or clearing the search box.';
        emp.appendChild(empT);
        emp.appendChild(empP);
        el.listContainer.appendChild(emp);
        return;
      }

      slice.forEach(function (row, idx) {
        var item = row.item;
        var latestLog = row.latestLog;
        var isExpanded = state.expandedKey === row.key;
        var dial = sanitizePhoneForTel(item.mobileNo);
        var rowNum = start + idx + 1;

        var rowEl = document.createElement('div');
        rowEl.className = 'row' + (isExpanded ? ' expanded' : '');

        var main = document.createElement('div');
        main.className = 'row-main';

        // Column 1: Name & Category
        var col1 = document.createElement('div');
        var nameLine = document.createElement('div');
        nameLine.className = 'app-name';
        var idxSpan = document.createElement('span');
        idxSpan.className = 'app-idx mono';
        idxSpan.textContent = rowNum + '.';
        nameLine.appendChild(idxSpan);
        nameLine.appendChild(document.createTextNode(item.name));
        var catDiv = document.createElement('div');
        catDiv.className = 'app-cat';
        catDiv.textContent = catLabel(item.category);
        if (item.appId) {
          catDiv.appendChild(document.createTextNode(' · App No: '));
          var appSpan = document.createElement('span');
          appSpan.className = 'mono';
          appSpan.style.color = '#334155';
          appSpan.textContent = item.appId;
          catDiv.appendChild(appSpan);
        }
        col1.appendChild(nameLine);
        col1.appendChild(catDiv);

        // Column 2: Contact No
        var col2 = document.createElement('div');
        col2.className = 'phone mono';
        col2.textContent = item.mobileNo || 'Not Available';

        // Column 3: Status & Latest Log
        var col3 = document.createElement('div');
        var stDiv = document.createElement('div');
        if (row.effectiveStatus === 'attended') {
          stDiv.className = 'st-attended';
          stDiv.textContent = 'Attended';
        } else if (row.effectiveStatus === 'will_attend_next_day') {
          stDiv.className = 'st-next';
          stDiv.textContent = 'Will be attend on next day';
        } else if (row.effectiveStatus === 'not_received') {
          stDiv.className = 'st-nr';
          stDiv.textContent = 'Not Received';
        } else {
          stDiv.className = 'st-pending';
          stDiv.textContent = 'Pending Call';
        }
        col3.appendChild(stDiv);
        if (latestLog) {
          var meta = document.createElement('div');
          meta.className = 'log-meta';
          meta.textContent =
            'By ' + latestLog.callerName + ' · ' + formatTs(latestLog.calledAtIso) +
            (latestLog.remarks ? ' · "' + latestLog.remarks + '"' : '');
          col3.appendChild(meta);
        }

        // Column 4: Actions
        var col4 = document.createElement('div');
        col4.className = 'row-actions';
        if (dial) {
          var callA = document.createElement('a');
          callA.className = 'btn btn-call';
          callA.href = 'tel:' + dial;
          callA.textContent = 'Call';
          callA.addEventListener('click', function () {
            openDrawer(row.key, latestLog);
          });
          col4.appendChild(callA);
        } else {
          var noPh = document.createElement('span');
          noPh.className = 'btn';
          noPh.style.opacity = '0.5';
          noPh.style.cursor = 'default';
          noPh.textContent = 'No No.';
          col4.appendChild(noPh);
        }

        var toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'btn' + (isExpanded ? ' btn-dark' : '');
        toggleBtn.textContent = isExpanded ? 'Close' : 'Update Status';
        toggleBtn.addEventListener('click', function () {
          if (isExpanded) {
            state.expandedKey = null;
            render();
          } else {
            openDrawer(row.key, latestLog);
          }
        });
        col4.appendChild(toggleBtn);

        main.appendChild(col1);
        main.appendChild(col2);
        main.appendChild(col3);
        main.appendChild(col4);
        rowEl.appendChild(main);

        if (isExpanded) {
          var drawer = document.createElement('div');
          drawer.className = 'drawer';

          var dTop = document.createElement('div');
          dTop.className = 'drawer-top';
          var dTitle = document.createElement('strong');
          dTitle.textContent = 'Record Call Outcome for ' + item.name + ' (' + catShort(item.category) + ')';
          var dCaller = document.createElement('span');
          dCaller.style.color = '#64748b';
          dCaller.textContent = 'Logging as ' + state.callerName;
          dTop.appendChild(dTitle);
          dTop.appendChild(dCaller);

          var oGrid = document.createElement('div');
          oGrid.className = 'outcome-grid';
          OUTCOMES.forEach(function (opt) {
            var ob = document.createElement('button');
            ob.type = 'button';
            ob.className = 'outcome-btn' + (state.selectedOutcome === opt.id ? ' active-' + opt.id : '');
            ob.textContent = opt.label;
            ob.addEventListener('click', function () {
              state.selectedOutcome = opt.id;
              render();
            });
            oGrid.appendChild(ob);
          });

          var saveRow = document.createElement('div');
          saveRow.className = 'save-row';
          var remInput = document.createElement('input');
          remInput.type = 'text';
          remInput.className = 'input';
          remInput.maxLength = 500;
          remInput.value = state.remarksDraft;
          remInput.placeholder = 'Enter calling remarks (e.g. Confirmed attendance tomorrow, switched off)...';
          remInput.addEventListener('input', function (e) {
            state.remarksDraft = e.target.value;
          });

          var saveBtn = document.createElement('button');
          saveBtn.type = 'button';
          saveBtn.className = 'btn btn-primary';
          saveBtn.disabled = state.savingKey === row.key;
          saveBtn.textContent = state.savingKey === row.key ? 'Saving...' : 'Save Status & Remarks';
          saveBtn.addEventListener('click', function () {
            submitCallLog(item, row.key, state.selectedOutcome, remInput.value);
          });

          saveRow.appendChild(remInput);
          saveRow.appendChild(saveBtn);

          drawer.appendChild(dTop);
          drawer.appendChild(oGrid);
          drawer.appendChild(saveRow);
          rowEl.appendChild(drawer);
        }

        el.listContainer.appendChild(rowEl);
      });
    }

    el.callerForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var val = cleanStr(el.callerNameInput.value, 120);
      if (val.length < 2) {
        el.callerError.textContent = 'Please enter your full name (at least 2 characters) to begin calling.';
        el.callerError.classList.remove('hidden');
        return;
      }
      el.callerError.classList.add('hidden');
      state.callerName = val;
      saveStoredCaller(val);
      render();
    });

    el.changeCallerBtn.addEventListener('click', function () {
      el.callerNameInput.value = state.callerName;
      state.callerName = '';
      state.expandedKey = null;
      render();
      try { el.callerNameInput.focus(); } catch (_e) {}
    });

    el.refreshBtn.addEventListener('click', function () { loadData(true); });
    el.bannerDismiss.addEventListener('click', hideBanner);

    el.searchInput.addEventListener('input', function (e) {
      state.searchQuery = e.target.value;
      state.page = 1;
      render();
    });

    el.statusSelect.addEventListener('change', function (e) {
      state.statusFilter = e.target.value;
      state.page = 1;
      render();
    });

    el.prevPageBtn.addEventListener('click', function () {
      if (state.page > 1) { state.page -= 1; render(); }
    });

    el.nextPageBtn.addEventListener('click', function () {
      state.page += 1;
      render();
    });

    render();
    loadData();
  })();
  </script>
</body>
</html>`;
}
