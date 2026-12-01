// Google Docs, Sheets and Slides inside InfoTech, for editing library documents.
//
// The library shows the editor inside the document page, in a <webview> that
// uses the Google storage below (see attachWebview). The admin shares the
// document "anyone with the link can edit" while it is being edited, so it works
// without a Google sign-in; signing in to Google there once gives full access.
// The storage is separate from the InfoTech login, presents itself as plain
// Chrome (Docs and Google's sign-in refuse unknown browsers), and may only show
// Google Docs, Drive and Google's sign-in: any other link opens in the normal browser.

const { app, BrowserWindow, session, shell } = require('electron');
const contextMenu = require('./context-menu');
const downloads = require('./downloads');

const PARTITION = 'persist:google-docs';
// Docs, Sheets and Slides editors (the library opens any of them for editing).
const EDITOR = /^https:\/\/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/[\w-]+\/edit/;

let prepared = false;

function isEditorUrl(url) {
  return EDITOR.test(url);
}

// Pages the Google storage may show: the editors, Drive, and Google's sign-in
// (signing in once gives the editor every feature: rename, File menu, version history).
const GOOGLE_HOSTS = new Set([
  'docs.google.com',
  'drive.google.com',
  'accounts.google.com',
  'accounts.youtube.com', // part of Google's sign-in redirects
  'www.google.com',       // ditto (CheckCookie / continue redirects)
  'myaccount.google.com',
]);

function isDocsUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && GOOGLE_HOSTS.has(u.host);
  } catch {
    return false;
  }
}

function prepare() {
  if (prepared) return;
  prepared = true;
  const ses = session.fromPartition(PARTITION);
  // Plain Chrome: without the "Electron" and "InfoTechDesktop" words Docs treats us as Chrome.
  ses.setUserAgent(app.userAgentFallback.replace(/\s(Electron|InfoTech\w*)\/\S+/g, ''));
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'clipboard-sanitized-write'));
  downloads.attach(ses); // File → Download in Docs still asks where to save
}

const open = new Map(); // editor URL → its window, so a second click focuses it

/**
 * Opens (or focuses) the editor in its own InfoTech window. The app creates it
 * itself rather than letting the page's window.open do it: a window the page
 * opens would share the page's session and identity.
 */
function openEditor(url, onClosed) {
  const key = url.split('?')[0].split('#')[0];
  const existing = open.get(key);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    return existing;
  }

  prepare();
  const win = new BrowserWindow({
    width: 1200,
    height: 900,
    title: 'Google Docs — InfoTech',
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: {
      partition: PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      // no preload: Google's page gets no bridge to the app
    },
  });
  guard(win.webContents);
  open.set(key, win);
  win.on('closed', () => {
    open.delete(key);
    onClosed?.();
  });
  win.loadURL(url);
  return win;
}

/** Keeps the Docs window (or webview) on Google's pages; everything else goes to the browser. */
function guard(webContents) {
  contextMenu.attach(webContents);

  const outside = (event, url) => {
    if (isDocsUrl(url)) return;
    event.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  };
  webContents.on('will-navigate', outside);
  webContents.on('will-redirect', (event, url, _inPlace, isMainFrame) => isMainFrame && outside(event, url));

  // A new tab from Docs (File → Make a copy, a document link) opens in the same view; anything else in the browser.
  webContents.setWindowOpenHandler(({ url }) => {
    if (isEditorUrl(url)) webContents.loadURL(url);
    else if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

/**
 * The editor inside an InfoTech page: allows a <webview> only for Google's
 * editor or sign-in, always in the Google storage, never with a preload or
 * Node.js, and guards where it can go. Pass the InfoTech window's webContents.
 */
function attachWebview(hostContents, isInternal) {
  hostContents.on('will-attach-webview', (event, prefs, params) => {
    const src = String(params.src || '');
    if (!isInternal(hostContents.getURL()) || !(isEditorUrl(src) || src.startsWith('https://accounts.google.com/'))) {
      event.preventDefault();
      return;
    }
    prepare();
    delete prefs.preload;
    prefs.partition = PARTITION;
    params.partition = PARTITION;
    prefs.nodeIntegration = false;
    prefs.nodeIntegrationInSubFrames = false;
    prefs.contextIsolation = true;
    prefs.sandbox = true;
    prefs.webviewTag = false;
    prefs.spellcheck = true;
  });
  hostContents.on('did-attach-webview', (_event, contents) => guard(contents));
}

module.exports = { isEditorUrl, openEditor, attachWebview };
