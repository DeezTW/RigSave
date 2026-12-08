// Updates from GitHub Releases.
// The installed app (NSIS) downloads the new installer and applies it on restart.
// The portable exe cannot replace itself: it only checks and opens the release page.
import { app, net, shell } from 'electron';
import updaterPkg from 'electron-updater';
import { isNewer, plainNotes } from '../core/release.mjs';

const { autoUpdater } = updaterPkg;

export function createUpdater({ owner, repo, send }) {
  const portable = !!process.env.PORTABLE_EXECUTABLE_FILE;
  const releasePage = `https://github.com/${owner}/${repo}/releases/latest`;
  let state = { status: 'idle', current: app.getVersion(), portable, supported: app.isPackaged || !!process.env.TSS_UPDATE_TEST };
  const set = patch => { state = { ...state, ...patch }; send(state); return state; };

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;
  autoUpdater.on('update-available', i => set({ status: 'available', version: i.version, notes: plainNotes(i.releaseNotes) }));
  autoUpdater.on('update-not-available', () => set({ status: 'latest' }));
  autoUpdater.on('download-progress', p => set({ status: 'downloading', progress: p.percent / 100 }));
  autoUpdater.on('update-downloaded', i => set({ status: 'ready', version: i.version }));
  autoUpdater.on('error', e => set({ status: 'error', error: String(e?.message || e).split('\n')[0].slice(0, 200) }));

  // Portable: read the latest release from the GitHub API
  async function checkPortable() {
    const r = await net.fetch(`https://api.github.com/repos/${owner}/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (r.status === 404) return set({ status: 'latest' });
    if (!r.ok) throw new Error('GitHub ' + r.status);
    const rel = await r.json();
    const version = String(rel.tag_name || '').replace(/^v/, '');
    if (!isNewer(version, state.current)) return set({ status: 'latest' });
    return set({ status: 'available', version, notes: plainNotes(rel.body) });
  }

  return {
    get state() { return state; },
    async check() {
      if (!state.supported) return set({ status: 'unsupported' });
      if (state.status === 'downloading' || state.status === 'ready') return state;
      set({ status: 'checking', error: null });
      try {
        if (portable) await checkPortable();
        else await autoUpdater.checkForUpdates();
      } catch (e) {
        set({ status: 'error', error: String(e?.message || e).split('\n')[0].slice(0, 200) });
      }
      return state;
    },
    async download() {
      if (portable) { await shell.openExternal(releasePage); return state; }
      if (state.status !== 'available') return state;
      set({ status: 'downloading', progress: 0 });
      autoUpdater.downloadUpdate().catch(() => { /* reported by the error event */ });
      return state;
    },
    install() {
      if (state.status !== 'ready') return state;
      setImmediate(() => autoUpdater.quitAndInstall(false, true));
      return state;
    },
  };
}
