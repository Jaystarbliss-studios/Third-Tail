import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowGuide(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  // Automatically suppress once running as an installed standalone app
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        data-testid="pwa-install-button"
        aria-label="Install Third Tail app"
        title="Install Third Tail app"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[#292930] bg-[#17171E] text-xs font-medium text-[#E4E4E7] transition-colors duration-200 hover:border-[#D51D45]/70 hover:bg-[#1E1E28] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D51D45] sm:h-9 sm:w-auto sm:px-3"
      >
        <Download
          className="h-3.5 w-3.5 text-[#D51D45]"
          aria-hidden="true"
        />
        <span className="hidden lg:inline">Install App</span>
        <span className="hidden sm:inline lg:hidden">Install</span>
      </button>

      {showGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            onClick={() => setShowGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-xl border border-[#292930] bg-[#121218] p-6 text-[#F4F4F5] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <img
                    src="/logo-mark.png"
                    alt="Third Tail logo"
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 rounded-lg border border-[#292930] object-cover"
                  />
                  <div>
                    <h2
                      id="pwa-install-modal-title"
                      className="font-display text-base font-bold text-white"
                    >
                      Install Third Tail
                    </h2>
                    <p className="text-xs text-[#A1A1AA]">
                      Launch full-screen from your home screen
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Close install instructions"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#A1A1AA] transition-colors hover:bg-[#1E1E28] hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {isIOS ? (
                <ol className="mt-5 space-y-2.5 text-sm text-[#D4D4D8]">
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D51D45]/20 font-mono text-[11px] font-semibold text-[#D51D45]">
                      1
                    </span>
                    <span>
                      Tap the{' '}
                      <strong className="inline-flex items-center gap-1 text-white">
                        <Share className="h-3.5 w-3.5" aria-hidden="true" />
                        Share
                      </strong>{' '}
                      button in your Safari toolbar.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D51D45]/20 font-mono text-[11px] font-semibold text-[#D51D45]">
                      2
                    </span>
                    <span>
                      Scroll down and tap{' '}
                      <strong className="text-white">Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D51D45]/20 font-mono text-[11px] font-semibold text-[#D51D45]">
                      3
                    </span>
                    <span>
                      Tap <strong className="text-white">Add</strong> to install
                      Third Tail as a standalone TV app.
                    </span>
                  </li>
                </ol>
              ) : (
                <ol className="mt-5 space-y-2.5 text-sm text-[#D4D4D8]">
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D51D45]/20 font-mono text-[11px] font-semibold text-[#D51D45]">
                      1
                    </span>
                    <span>
                      Open Third Tail directly in{' '}
                      <strong className="text-white">
                        Chrome, Edge, or Safari
                      </strong>
                      .
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D51D45]/20 font-mono text-[11px] font-semibold text-[#D51D45]">
                      2
                    </span>
                    <span>
                      Click the{' '}
                      <strong className="text-white">Install icon</strong> in
                      your browser address bar (or browser menu →{' '}
                      <strong className="text-white">Install Third Tail</strong>
                      ).
                    </span>
                  </li>
                </ol>
              )}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-6 w-full rounded-md bg-[#D51D45] py-2 text-sm font-medium text-white transition-colors hover:bg-[#E1244E]"
              >
                Got it
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
