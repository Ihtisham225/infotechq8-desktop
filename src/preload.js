// The narrow "safe bridge" between the page and the desktop: it tells the page
// it runs inside the app, and hands the library a file opened with InfoTech.
// Runs sandboxed with context isolation: the page sees only what is exposed here.

const { contextBridge, ipcRenderer } = require('electron');

const versionArg = process.argv.find((arg) => arg.startsWith('--infotech-version='));

contextBridge.exposeInMainWorld('infotechDesktop', {
  version: versionArg ? versionArg.split('=')[1] : null,
  platform: process.platform,
  // The library may show Google's editor inside the page (a <webview> with its own Google sign-in).
  googleWebview: true,
  // The Word/PDF file opened with InfoTech from the computer, for the library's
  // "Open a file" page. The app only answers that page; anywhere else it's null.
  takeOpenedFile: () => ipcRenderer.invoke('opened-file:take'),
  // App updates, for the pill in the corner (like UC-Ultra).
  getUpdateState: () => ipcRenderer.invoke('update:state'),
  onUpdateState: (callback) => {
    ipcRenderer.invoke('update:state'); // tells the app this page shows the pill
    ipcRenderer.on('update-state', (_event, state) => callback(state));
  },
  installUpdate: () => ipcRenderer.send('update:install'),
});
