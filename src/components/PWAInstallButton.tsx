import {useState} from 'react';
import {Download, Share, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'lobby';
}

export function PWAInstallButton({variant = 'header'}: PWAInstallButtonProps) {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  // Only emphasize on Chromium/Android/iOS, or provide a helpful subtle button in the lobby
  const label = isIOS ? 'Install app' : 'Install app';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={
          variant === 'lobby'
            ? 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#14181F] px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:bg-[#1B202A] hover:text-white whitespace-nowrap shrink-0'
            : 'inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/10 bg-[#14181F] px-3 py-1.5 text-sm font-medium text-slate-200 transition-colors hover:bg-[#1B202A] hover:text-white whitespace-nowrap shrink-0'
        }
      >
        <Download className="h-4 w-4 text-[#4F7CFF]" aria-hidden="true" />
        <span>{label}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#14181F] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="install-guide-title" className="text-lg font-semibold text-white">
                Install Meetline
              </h2>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
                aria-label="Close install instructions"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-3 text-sm leading-relaxed text-slate-300">
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 font-mono text-xs text-[#4F7CFF]">01</span>
                  <span>
                    Tap the <Share className="mx-0.5 inline h-4 w-4 text-slate-100" aria-hidden="true" />{' '}
                    <strong className="font-medium text-white">Share</strong> button in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 font-mono text-xs text-[#4F7CFF]">02</span>
                  <span>
                    Scroll down and select <strong className="font-medium text-white">Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 font-mono text-xs text-[#4F7CFF]">03</span>
                  <span>Tap <strong className="font-medium text-white">Add</strong> to launch full screen anytime.</span>
                </li>
              </ol>
            ) : (
              <p className="mt-4 text-sm leading-relaxed text-slate-300">
                Open your browser menu and choose <strong className="font-medium text-white">Install app</strong> or{' '}
                <strong className="font-medium text-white">Add to Home Screen</strong> to use Meetline as a standalone app with fast offline loading.
              </p>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 min-h-[44px] w-full rounded-xl bg-[#4F7CFF] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#3F6DF5]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
