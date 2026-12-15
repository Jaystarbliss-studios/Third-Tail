import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, LogOut, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react';
import type {
  Channel,
  ProxyRelayKind,
  SavedPlaylist,
  XtreamMemorySession,
} from '../types/channel';
import { DEMO_KIDS_M3U_URL } from '../lib/channels';

type ImporterTab = 'm3u' | 'xtream';

interface PlaylistImporterProps {
  isOpen: boolean;
  proxyBaseUrl: string | null;
  relayKind: ProxyRelayKind;
  customProxyUrl: string | null;
  savedM3uPlaylists: SavedPlaylist[];
  xtreamSession: XtreamMemorySession | null;
  onClose: () => void;
  onSaveCustomProxyUrl: (
    rawUrl: string,
  ) => { ok: true; normalized: string | null } | { ok: false; error: string };
  onM3uImportSuccess: (playlist: SavedPlaylist, channels: Channel[]) => void;
  onXtreamConnected: (session: XtreamMemorySession) => void;
  onDisconnectXtream: () => void;
  onRemoveM3uPlaylist: (playlistId: string) => void;
}

export function PlaylistImporter({
  isOpen,
  proxyBaseUrl,
  relayKind,
  customProxyUrl,
  savedM3uPlaylists,
  xtreamSession,
  onClose,
  onSaveCustomProxyUrl,
  onM3uImportSuccess,
  onXtreamConnected,
  onDisconnectXtream,
  onRemoveM3uPlaylist,
}: PlaylistImporterProps) {
  const [activeTab, setActiveTab] = useState<ImporterTab>('m3u');
  const [workerUrlDraft, setWorkerUrlDraft] = useState(customProxyUrl ?? '');
  const [workerSaveFeedback, setWorkerSaveFeedback] = useState<string | null>(
    null,
  );

  // M3U form state
  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uName, setM3uName] = useState('');

  // Xtream form state — held strictly in React memory (never persisted to localStorage)
  const [serverUrl, setServerUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Shared submission status
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const submitM3uImport = async (urlToFetch: string, labelOverride?: string) => {
    const trimmed = urlToFetch.trim();
    if (!trimmed) {
      setErrorMsg('Please paste an .m3u or .m3u8 playlist URL first.');
      setSuccessMsg(null);
      return;
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      setErrorMsg('Playlist URL must begin with https:// or http://.');
      setSuccessMsg(null);
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const response = await fetch('/api/parse-m3u', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: trimmed,
          name: labelOverride || m3uName.trim() || undefined,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json()
        : null;
      if (!response.ok || !payload) {
        throw new Error(
          payload?.error ||
            `Could not parse this M3U playlist (HTTP ${response.status}).`,
        );
      }

      onM3uImportSuccess(payload.playlist, payload.channels);
      setSuccessMsg(
        `Imported ${payload.channels.length} channels from ${payload.playlist.name}.`,
      );
      setM3uName('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to import playlist. Verify the URL is publicly accessible.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleM3uSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitM3uImport(m3uUrl);
  };

  const handleLoadDemoKids = () => {
    setM3uUrl(DEMO_KIDS_M3U_URL);
    setM3uName('IPTV-Org Kids');
    void submitM3uImport(DEMO_KIDS_M3U_URL, 'IPTV-Org Kids');
  };

  const handleXtreamSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedServer = serverUrl.trim();
    const trimmedUser = username.trim();
    const trimmedPass = password.trim();

    if (!trimmedServer || !trimmedUser || !trimmedPass) {
      setErrorMsg('Server URL, username, and password are all required.');
      setSuccessMsg(null);
      return;
    }
    if (!/^https?:\/\//i.test(trimmedServer)) {
      setErrorMsg('Server URL must begin with https:// or http://.');
      setSuccessMsg(null);
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const response = await fetch('/api/xtream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverUrl: trimmedServer,
          username: trimmedUser,
          password: trimmedPass,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json()
        : null;
      if (!response.ok || !payload) {
        throw new Error(
          payload?.error ||
            `Failed to authenticate with Xtream Codes server (HTTP ${response.status}).`,
        );
      }

      onXtreamConnected({
        serverUrl: trimmedServer,
        username: trimmedUser,
        password: trimmedPass,
        playlist: payload.playlist,
        channels: payload.channels,
      });

      setSuccessMsg(
        `Connected in-memory and loaded ${payload.channels.length} live streams.`,
      );
      setPassword('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not reach the Xtream Codes endpoint.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDisconnect = () => {
    onDisconnectXtream();
    setServerUrl('');
    setUsername('');
    setPassword('');
    setErrorMsg(null);
    setSuccessMsg('Xtream session disconnected and cleared from memory.');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="importer-title"
      className="fixed inset-0 z-50 flex justify-end"
    >
      {/* Dark cinematic scrim backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/80 transition-opacity"
      />

      {/* Dark Slide-over Drawer Panel */}
      <div className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#292930] bg-[#101014] shadow-2xl shadow-black/70">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-[#292930] px-6 py-5">
          <div>
            <h2
              id="importer-title"
              className="font-display text-base font-bold tracking-tight text-[#F4F4F5]"
            >
              Import Playlist
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A]">
              Text metadata parsed on server · video streams directly in-browser
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close playlist importer"
            className="flex h-10 w-10 items-center justify-center rounded-md text-[#A1A1AA] transition-colors hover:bg-[#17171E] hover:text-[#F4F4F5] focus-visible:outline-2 focus-visible:outline-[#D51D45]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Underline Tabs */}
        <div
          role="tablist"
          aria-label="Import method"
          className="flex gap-6 border-b border-[#292930] px-6"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'm3u'}
            onClick={() => {
              setActiveTab('m3u');
              setErrorMsg(null);
              setSuccessMsg(null);
            }}
            className={`relative py-3.5 text-xs font-medium tracking-wide transition-colors ${
              activeTab === 'm3u'
                ? 'text-[#F4F4F5]'
                : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
            }`}
          >
            M3U Playlist URL
            <span
              className={`absolute bottom-0 left-0 right-0 h-[2px] bg-[#D51D45] transition-transform duration-200 ${
                activeTab === 'm3u' ? 'scale-x-100' : 'scale-x-0'
              }`}
            />
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'xtream'}
            onClick={() => {
              setActiveTab('xtream');
              setErrorMsg(null);
              setSuccessMsg(null);
            }}
            className={`relative py-3.5 text-xs font-medium tracking-wide transition-colors ${
              activeTab === 'xtream'
                ? 'text-[#F4F4F5]'
                : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
            }`}
          >
            Xtream Codes Login
            <span
              className={`absolute bottom-0 left-0 right-0 h-[2px] bg-[#D51D45] transition-transform duration-200 ${
                activeTab === 'xtream' ? 'scale-x-100' : 'scale-x-0'
              }`}
            />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-6 py-6">
          {activeTab === 'm3u' ? (
            <form onSubmit={handleM3uSubmit} noValidate className="space-y-5">
              <div>
                <label
                  htmlFor="m3u-url-input"
                  className="block text-xs font-medium text-[#F4F4F5]"
                >
                  Playlist URL (.m3u or .m3u8)
                </label>
                <input
                  id="m3u-url-input"
                  type="url"
                  value={m3uUrl}
                  onChange={(e) => setM3uUrl(e.target.value)}
                  placeholder="https://example.com/channels.m3u"
                  className="mt-1.5 h-10 w-full rounded-md border border-[#292930] bg-[#17171E] px-3 text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:border-[#D51D45] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="m3u-name-input"
                  className="block text-xs font-medium text-[#F4F4F5]"
                >
                  Playlist Label{' '}
                  <span className="font-normal text-[#71717A]">(optional)</span>
                </label>
                <input
                  id="m3u-name-input"
                  type="text"
                  value={m3uName}
                  onChange={(e) => setM3uName(e.target.value)}
                  placeholder="e.g. Kids & Family"
                  className="mt-1.5 h-10 w-full rounded-md border border-[#292930] bg-[#17171E] px-3 text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:border-[#D51D45] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#D51D45] px-4 text-xs font-semibold tracking-wide text-white transition-colors duration-200 hover:bg-[#F02D58] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Fetching &amp; Parsing...</span>
                    </>
                  ) : (
                    <span>Import M3U Playlist</span>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleLoadDemoKids}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-[#292930] bg-[#17171E] px-4 text-xs font-medium text-[#F4F4F5] transition-colors duration-200 hover:border-[#3F3F4A] hover:bg-[#1B1B23] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#D51D45]" aria-hidden="true" />
                  <span>Load Demo Kids Playlist</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Active In-Memory Xtream Session Banner + Disconnect Button */}
              {xtreamSession && (
                <div className="rounded-lg border border-[#D51D45]/40 bg-[#D51D45]/10 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-display text-xs font-semibold text-[#F4F4F5]">
                        Active In-Memory Session
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-[#A1A1AA]">
                        {xtreamSession.playlist.sourceLabel} ·{' '}
                        {xtreamSession.channels.length} channels
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-[#292930] bg-[#17171E] px-3 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-[#D51D45] hover:bg-[#1B1B23]"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Disconnect Xtream Session</span>
                  </button>
                </div>
              )}

              <div className="flex items-start gap-2.5 rounded-md border border-[#292930] bg-[#17171E]/85 p-3 text-xs leading-relaxed text-[#A1A1AA]">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#D51D45]"
                  aria-hidden="true"
                />
                <span>
                  Xtream credentials and streams are kept strictly in browser memory for this session and are never written to localStorage.
                </span>
              </div>

              <form onSubmit={handleXtreamSubmit} noValidate className="space-y-4">
                <div>
                  <label
                    htmlFor="xtream-server-input"
                    className="block text-xs font-medium text-[#F4F4F5]"
                  >
                    Server URL
                  </label>
                  <input
                    id="xtream-server-input"
                    type="url"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder="https://provider.example.com:8443"
                    className="mt-1.5 h-10 w-full rounded-md border border-[#292930] bg-[#17171E] px-3 text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:border-[#D51D45] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="xtream-user-input"
                    className="block text-xs font-medium text-[#F4F4F5]"
                  >
                    Username
                  </label>
                  <input
                    id="xtream-user-input"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Account username"
                    className="mt-1.5 h-10 w-full rounded-md border border-[#292930] bg-[#17171E] px-3 text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:border-[#D51D45] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="xtream-pass-input"
                    className="block text-xs font-medium text-[#F4F4F5]"
                  >
                    Password
                  </label>
                  <input
                    id="xtream-pass-input"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Account password"
                    className="mt-1.5 h-10 w-full rounded-md border border-[#292930] bg-[#17171E] px-3 text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:border-[#D51D45] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="mt-2 inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#D51D45] px-4 text-xs font-semibold tracking-wide text-white transition-colors duration-200 hover:bg-[#F02D58] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Connecting...</span>
                    </>
                  ) : (
                    <span>Connect Xtream Account</span>
                  )}
                </button>
              </form>
            </div>
          )}

          {/* Inline Validation / Feedback Messages */}
          {errorMsg && (
            <div
              role="alert"
              className="mt-5 rounded-md border border-[#D51D45]/45 bg-[#D51D45]/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#FCA5A5]"
            >
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="mt-5 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-200"
            >
              {successMsg}
            </div>
          )}

          {/* Saved M3U Playlists List (Persisted in localStorage) */}
          <div className="mt-8 border-t border-[#292930] pt-6">
            <div className="flex items-baseline justify-between">
              <h3 className="font-display text-xs font-semibold tracking-tight text-[#F4F4F5]">
                Saved M3U Playlists
              </h3>
              <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
                {savedM3uPlaylists.length} stored locally
              </span>
            </div>

            {savedM3uPlaylists.length === 0 ? (
              <p className="mt-3 text-xs leading-relaxed text-[#71717A]">
                Imported M3U playlists are saved in your browser storage and appear under the Custom directory tab.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[#292930]/80 border-t border-[#292930]/80">
                {savedM3uPlaylists.map((pl) => (
                  <li
                    key={pl.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#F4F4F5]">
                        {pl.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#71717A]">
                        M3U · {pl.channelCount} channels
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveM3uPlaylist(pl.id)}
                      aria-label={`Remove playlist ${pl.name}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[#71717A] transition-colors hover:bg-[#D51D45]/15 hover:text-[#D51D45]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* HLS CORS Relay Status & Optional External Cloudflare Worker URL */}
          <div className="mt-8 border-t border-[#292930] pt-6">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display text-xs font-semibold tracking-tight text-[#F4F4F5]">
                HLS CORS Relay
              </h3>
              <span className="font-mono text-[11px] text-[#D51D45]">
                {relayKind === 'cloudflare-worker'
                  ? 'Cloudflare Worker Active'
                  : relayKind === 'built-in-server'
                    ? 'Built-in Relay Active'
                    : 'Not Configured'}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
              {relayKind === 'cloudflare-worker' && proxyBaseUrl ? (
                <>
                  CORS-restricted and HTTP streams are relayed via{' '}
                  <span className="font-mono text-[#F4F4F5]">
                    {(() => {
                      try {
                        return new URL(proxyBaseUrl).hostname;
                      } catch {
                        return proxyBaseUrl;
                      }
                    })()}
                  </span>
                  .
                </>
              ) : relayKind === 'built-in-server' ? (
                <>
                  The built-in same-origin HLS CORS relay is active automatically, fixing browser CORS blocks (including Pluto TV /{' '}
                  <span className="font-mono text-[#F4F4F5]">jmp2.uk</span> and HTTP streams) out of the box. Optionally enter your own Cloudflare Worker URL below when hosting statically on Netlify.
                </>
              ) : (
                <>
                  Enter a deployed Cloudflare Worker URL below (or set{' '}
                  <span className="font-mono text-[#F4F4F5]">VITE_HLS_PROXY_URL</span>) to relay CORS-blocked and HTTP streams at $0 Netlify cost.
                </>
              )}
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const res = onSaveCustomProxyUrl(workerUrlDraft);
                if (res.ok) {
                  setWorkerSaveFeedback(
                    res.normalized
                      ? 'Saved custom Cloudflare Worker relay URL.'
                      : 'Cleared custom URL (reverted to default relay).',
                  );
                } else {
                  setWorkerSaveFeedback(res.error);
                }
              }}
              className="mt-3 flex gap-2"
            >
              <label htmlFor="custom-worker-url" className="sr-only">
                Custom Cloudflare Worker URL
              </label>
              <input
                id="custom-worker-url"
                type="url"
                value={workerUrlDraft}
                onChange={(e) => {
                  setWorkerUrlDraft(e.target.value);
                  setWorkerSaveFeedback(null);
                }}
                placeholder="https://your-worker.workers.dev (optional)"
                className="h-9 min-w-0 flex-1 rounded-md border border-[#292930] bg-[#17171E] px-2.5 text-xs text-[#F4F4F5] placeholder:text-[#71717A] focus:border-[#D51D45] focus:outline-none"
              />
              <button
                type="submit"
                className="h-9 shrink-0 rounded-md border border-[#292930] bg-[#17171E] px-3 text-xs font-medium text-[#F4F4F5] transition-colors hover:border-[#D51D45] hover:bg-[#1B1B23]"
              >
                Save
              </button>
            </form>
            {workerSaveFeedback && (
              <p className="mt-1.5 text-[11px] text-[#A1A1AA]">
                {workerSaveFeedback}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
