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

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || 'Could not parse this M3U playlist.');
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

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(
          payload?.error || 'Failed to authenticate with Xtream Codes server.',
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
      {/* Soft milky scrim backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-[#1F1D2B]/25 backdrop-blur-[2px] transition-opacity"
      />

      {/* Slide-over drawer panel */}
      <div className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-purple-900/15 bg-[#FAF8FA]/95 backdrop-blur-xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-purple-900/10 px-6 py-5">
          <div>
            <h2
              id="importer-title"
              className="font-display text-base font-semibold tracking-tight text-[#1F1D2B]"
            >
              Import Playlist
            </h2>
            <p className="mt-0.5 text-xs text-[#6E6B7B]">
              Text metadata parsed on server · video streams directly in-browser
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close playlist importer"
            className="flex h-10 w-10 items-center justify-center rounded-[2px] text-[#6E6B7B] transition-colors hover:bg-purple-900/5 hover:text-[#1F1D2B] focus-visible:outline-2 focus-visible:outline-[#7C69EF]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Underline Tabs */}
        <div
          role="tablist"
          aria-label="Import method"
          className="flex gap-6 border-b border-purple-900/10 px-6"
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
                ? 'text-[#1F1D2B]'
                : 'text-[#6E6B7B] hover:text-[#1F1D2B]'
            }`}
          >
            M3U Playlist URL
            <span
              className={`absolute bottom-0 left-0 right-0 h-[2px] bg-[#7C69EF] transition-transform duration-200 ${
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
                ? 'text-[#1F1D2B]'
                : 'text-[#6E6B7B] hover:text-[#1F1D2B]'
            }`}
          >
            Xtream Codes Login
            <span
              className={`absolute bottom-0 left-0 right-0 h-[2px] bg-[#7C69EF] transition-transform duration-200 ${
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
                  className="block text-xs font-medium text-[#1F1D2B]"
                >
                  Playlist URL (.m3u or .m3u8)
                </label>
                <input
                  id="m3u-url-input"
                  type="url"
                  value={m3uUrl}
                  onChange={(e) => setM3uUrl(e.target.value)}
                  placeholder="https://example.com/channels.m3u"
                  className="mt-1.5 h-10 w-full rounded-[2px] border border-purple-900/15 bg-white/75 px-3 text-sm text-[#1F1D2B] placeholder:text-[#6E6B7B]/60 focus:border-[#7C69EF] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="m3u-name-input"
                  className="block text-xs font-medium text-[#1F1D2B]"
                >
                  Playlist Label{' '}
                  <span className="font-normal text-[#6E6B7B]">(optional)</span>
                </label>
                <input
                  id="m3u-name-input"
                  type="text"
                  value={m3uName}
                  onChange={(e) => setM3uName(e.target.value)}
                  placeholder="e.g. Kids & Family"
                  className="mt-1.5 h-10 w-full rounded-[2px] border border-purple-900/15 bg-white/75 px-3 text-sm text-[#1F1D2B] placeholder:text-[#6E6B7B]/60 focus:border-[#7C69EF] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[2px] bg-[#7C69EF] px-4 text-xs font-medium tracking-wide text-white transition-colors duration-200 hover:bg-[#6B8AFD] disabled:cursor-not-allowed disabled:opacity-60"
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
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[2px] border border-purple-900/15 bg-white/70 px-4 text-xs font-medium text-[#1F1D2B] transition-colors duration-200 hover:border-[#7C69EF] hover:text-[#7C69EF] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#7C69EF]" aria-hidden="true" />
                  <span>Load Demo Kids Playlist</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Active In-Memory Xtream Session Banner + Disconnect Button */}
              {xtreamSession && (
                <div className="border border-[#7C69EF]/30 bg-[#EDE6FA]/55 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-display text-xs font-semibold text-[#1F1D2B]">
                        Active In-Memory Session
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-[#6E6B7B]">
                        {xtreamSession.playlist.sourceLabel} ·{' '}
                        {xtreamSession.channels.length} channels
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-[2px] border border-purple-900/15 bg-white/80 px-3 text-xs font-medium text-[#1F1D2B] transition-colors hover:border-rose-400 hover:text-rose-700"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Disconnect Xtream Session</span>
                  </button>
                </div>
              )}

              <div className="flex items-start gap-2.5 border border-purple-900/10 bg-white/60 p-3 text-xs leading-relaxed text-[#6E6B7B]">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#7C69EF]"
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
                    className="block text-xs font-medium text-[#1F1D2B]"
                  >
                    Server URL
                  </label>
                  <input
                    id="xtream-server-input"
                    type="url"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder="https://provider.example.com:8443"
                    className="mt-1.5 h-10 w-full rounded-[2px] border border-purple-900/15 bg-white/75 px-3 text-sm text-[#1F1D2B] placeholder:text-[#6E6B7B]/60 focus:border-[#7C69EF] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="xtream-user-input"
                    className="block text-xs font-medium text-[#1F1D2B]"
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
                    className="mt-1.5 h-10 w-full rounded-[2px] border border-purple-900/15 bg-white/75 px-3 text-sm text-[#1F1D2B] placeholder:text-[#6E6B7B]/60 focus:border-[#7C69EF] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="xtream-pass-input"
                    className="block text-xs font-medium text-[#1F1D2B]"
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
                    className="mt-1.5 h-10 w-full rounded-[2px] border border-purple-900/15 bg-white/75 px-3 text-sm text-[#1F1D2B] placeholder:text-[#6E6B7B]/60 focus:border-[#7C69EF] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="mt-2 inline-flex h-10 w-full items-center justify-center gap-2 rounded-[2px] bg-[#7C69EF] px-4 text-xs font-medium tracking-wide text-white transition-colors duration-200 hover:bg-[#6B8AFD] disabled:cursor-not-allowed disabled:opacity-60"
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
              className="mt-5 border border-rose-500/25 bg-rose-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-rose-900"
            >
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="mt-5 border border-[#7C69EF]/30 bg-[#EDE6FA]/60 px-3.5 py-2.5 text-xs leading-relaxed text-[#1F1D2B]"
            >
              {successMsg}
            </div>
          )}

          {/* Saved M3U Playlists List (Persisted in localStorage) */}
          <div className="mt-8 border-t border-purple-900/10 pt-6">
            <div className="flex items-baseline justify-between">
              <h3 className="font-display text-xs font-semibold tracking-tight text-[#1F1D2B]">
                Saved M3U Playlists
              </h3>
              <span className="font-mono text-[11px] tabular-nums text-[#6E6B7B]">
                {savedM3uPlaylists.length} stored locally
              </span>
            </div>

            {savedM3uPlaylists.length === 0 ? (
              <p className="mt-3 text-xs leading-relaxed text-[#6E6B7B]">
                Imported M3U playlists are saved in your browser storage and appear under the Custom directory tab.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-purple-900/10 border-t border-purple-900/10">
                {savedM3uPlaylists.map((pl) => (
                  <li
                    key={pl.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#1F1D2B]">
                        {pl.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#6E6B7B]">
                        M3U · {pl.channelCount} channels
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveM3uPlaylist(pl.id)}
                      aria-label={`Remove playlist ${pl.name}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] text-[#6E6B7B] transition-colors hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* HLS CORS Relay Status & Optional External Cloudflare Worker URL */}
          <div className="mt-8 border-t border-purple-900/10 pt-6">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display text-xs font-semibold tracking-tight text-[#1F1D2B]">
                HLS CORS Relay
              </h3>
              <span className="font-mono text-[11px] text-[#5B48D1]">
                {relayKind === 'cloudflare-worker'
                  ? 'Cloudflare Worker Active'
                  : relayKind === 'built-in-server'
                    ? 'Built-in Relay Active'
                    : 'Not Configured'}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#6E6B7B]">
              {relayKind === 'cloudflare-worker' && proxyBaseUrl ? (
                <>
                  CORS-restricted and HTTP streams are relayed via{' '}
                  <span className="font-mono text-[#1F1D2B]">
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
                  The built-in same-origin HLS CORS relay is active automatically, fixing browser CORS blocks (including Pluto TV / <span className="font-mono text-[#1F1D2B]">jmp2.uk</span> and HTTP streams) out of the box. Optionally enter your own Cloudflare Worker URL below when hosting statically on Netlify.
                </>
              ) : (
                <>
                  Enter a deployed Cloudflare Worker URL below (or set{' '}
                  <span className="font-mono text-[#1F1D2B]">VITE_HLS_PROXY_URL</span>) to relay CORS-blocked and HTTP streams at $0 Netlify cost.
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
                className="h-9 min-w-0 flex-1 rounded-[2px] border border-purple-900/15 bg-white/75 px-2.5 text-xs text-[#1F1D2B] placeholder:text-[#6E6B7B]/60 focus:border-[#7C69EF] focus:outline-none"
              />
              <button
                type="submit"
                className="h-9 shrink-0 rounded-[2px] border border-purple-900/15 bg-white/80 px-3 text-xs font-medium text-[#1F1D2B] transition-colors hover:border-[#7C69EF] hover:text-[#7C69EF]"
              >
                Save
              </button>
            </form>
            {workerSaveFeedback && (
              <p className="mt-1.5 text-[11px] text-[#5B48D1]">
                {workerSaveFeedback}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
