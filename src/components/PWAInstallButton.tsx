import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  MonitorDown,
  Smartphone,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  downloadMacDesktopLauncher,
  downloadWindowsDesktopInstaller,
  downloadWindowsExeInstaller,
  downloadWindowsUrlShortcut,
} from '../utils/pcInstaller';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) {
    return null;
  }

  const appUrl =
    typeof window !== 'undefined' ? window.location.origin : '';

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuideModal(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        title={
          isInstallable
            ? "Install Nicholas O'Dwyer MIDP directly on your PC"
            : isIOS
            ? 'View iOS Home Screen installation steps'
            : 'Download & install Nicholas O’Dwyer MIDP on your PC'
        }
        className="px-3 py-1.5 rounded-[6px] text-[12px] font-bold bg-[#2366a4] hover:bg-[#1c558a] text-white border border-[#3b82c4] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow-xs"
      >
        {isIOS ? (
          <Smartphone className="w-3.5 h-3.5" />
        ) : (
          <MonitorDown className="w-3.5 h-3.5" />
        )}
        <span>{isIOS ? 'Install on iOS' : 'Install PC App'}</span>
      </button>

      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0a1728]/60 backdrop-blur-[2px]">
          <div
            className="w-full max-w-lg rounded-[12px] bg-white border border-[#d9e2ed] p-6 shadow-[0_20px_60px_rgba(20,37,61,0.35)] text-[#263449]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwaInstallModalTitle"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-192x192.png"
                  alt="Nicholas O'Dwyer MIDP"
                  className="w-10 h-10 rounded-[8px] border border-[#dce6f2] shrink-0"
                />
                <div>
                  <h3
                    id="pwaInstallModalTitle"
                    className="text-[16px] font-bold text-[#14253d] m-0"
                  >
                    {isIOS
                      ? 'Install on iPhone / iPad'
                      : "Download & Install Nicholas O'Dwyer MIDP on PC"}
                  </h3>
                  <p className="text-[12px] text-[#6c7e90] m-0">
                    Standalone PC desktop window with live cloud sync &amp; offline support
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Close"
                className="text-[#6c7e90] hover:text-[#14253d] bg-transparent border-0 text-[16px] font-bold p-1 cursor-pointer leading-none"
              >
                ✕
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2 text-[13px] text-[#334a64] pl-5 m-0">
                <li>
                  Tap the <strong>Share</strong> icon in the Safari toolbar.
                </li>
                <li>
                  Scroll down and select <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong> to launch NOD MIDP like a native app.
                </li>
              </ol>
            ) : (
              <div className="mt-4 space-y-4 text-[13px] text-[#334a64]">
                <div className="bg-[#f4f9ff] border border-[#c5ddf5] rounded-[8px] p-3.5 space-y-2.5">
                  <div className="text-[12px] font-bold text-[#14253d]">
                    Option 1 — Download PC Desktop Installer (Windows &amp; Mac)
                  </div>
                  <p className="text-[12px] text-[#475e77] m-0 leading-relaxed">
                    Download the Windows <strong>.exe</strong> setup file to create Desktop
                    &amp; Start Menu shortcuts and launch the workspace in its own standalone
                    PC window:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => downloadWindowsExeInstaller(appUrl)}
                      className="bg-[#2366a4] hover:bg-[#194f82] text-white border border-[#2366a4] rounded-[6px] px-3 py-2 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 shadow-xs"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Windows Installer (.exe)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => downloadWindowsDesktopInstaller(appUrl)}
                      className="bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#cbd6e4] rounded-[6px] px-3 py-2 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-[#2366a4]" />
                      <span>Windows Script (.cmd)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => downloadWindowsUrlShortcut(appUrl)}
                      className="bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#cbd6e4] rounded-[6px] px-3 py-2 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-[#2366a4]" />
                      <span>Windows Shortcut (.url)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => downloadMacDesktopLauncher(appUrl)}
                      className="bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#cbd6e4] rounded-[6px] px-3 py-2 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-[#2366a4]" />
                      <span>macOS Launcher (.command)</span>
                    </button>
                  </div>
                </div>

                <div className="bg-[#fbfcfe] border border-[#dce6f2] rounded-[8px] p-3.5 space-y-2.5">
                  <div className="text-[12px] font-bold text-[#14253d]">
                    Option 2 — Install Directly from Edge or Chrome
                  </div>
                  <p className="text-[12px] text-[#475e77] m-0 leading-relaxed">
                    Open this workspace in a top-level browser tab and click the{' '}
                    <strong>Install</strong> icon in the address bar (or{' '}
                    <strong>Browser Menu → Apps → Install this site as an app</strong>):
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={appUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="bg-white hover:bg-[#edf6ff] text-[#205a87] border border-[#b5d5ef] rounded-[6px] px-3 py-1.5 text-[12px] font-bold inline-flex items-center gap-1.5 no-underline"
                    >
                      <span>Open Top-Level Tab</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>

                    <button
                      type="button"
                      onClick={handleCopyUrl}
                      className="bg-white hover:bg-[#edf6ff] text-[#14253d] border border-[#cbd6e4] rounded-[6px] px-3 py-1.5 text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5"
                    >
                      {copiedUrl ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#197a54]" />
                          <span>Copied URL</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#2366a4]" />
                          <span>Copy App URL</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="bg-[#14253d] hover:bg-[#1e3556] text-white border-0 rounded-[6px] px-4 py-2 text-[13px] font-bold cursor-pointer transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
