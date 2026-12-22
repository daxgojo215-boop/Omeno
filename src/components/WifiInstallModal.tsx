import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Smartphone, Wifi, X } from 'lucide-react';
import { normalizeRoomCode } from '../shared/gameConstants.ts';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface WifiInstallModalProps {
  roomId: string;
  onClose: () => void;
}

interface LanInfoResponse {
  port: number;
  lanUrls: string[];
  appUrl: string | null;
}

export const WifiInstallModal: React.FC<WifiInstallModalProps> = ({ roomId, onClose }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [lanInfo, setLanInfo] = useState<LanInfoResponse | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const code = normalizeRoomCode(roomId);
  const shareUrl = `${window.location.origin}/?room=${encodeURIComponent(code)}`;

  useEffect(() => {
    let active = true;
    fetch('/api/lan-info')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LanInfoResponse | null) => {
        if (active && data) setLanInfo(data);
      })
      .catch(() => {
        // Ignore
      });
    return () => {
      active = false;
    };
  }, []);

  const copyText = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      window.setTimeout(() => setCopiedUrl(null), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]">
      <div className="w-full max-w-lg rounded-2xl bg-[#1a2016] border border-[#f5f0e0]/15 shadow-2xl p-6 animate-overlay-enter">
        <div className="flex items-center justify-between pb-4 border-b border-[#f5f0e0]/10">
          <div className="flex items-center gap-2.5">
            <Wifi className="w-5 h-5 text-[#d8a136]" />
            <h2 className="font-display text-lg font-bold text-[#f7f4eb]">
              Wi-Fi Multiplayer &amp; Android Install
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg hover:bg-[#2a3324] text-[#c5c4b4] hover:text-[#f7f4eb] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-5 pt-4 text-sm text-[#d4d4c6]">
          {/* Share link */}
          <div>
            <div className="text-xs font-medium text-[#b5b6a6] mb-1.5">
              Invite link for room <span className="font-mono-tab text-[#f7f4eb]">{code}</span>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="flex-1 h-9 px-3 rounded-lg bg-[#12160f] border border-[#f5f0e0]/15 text-xs font-mono-tab text-[#f7f4eb] truncate"
              />
              <button
                type="button"
                onClick={() => void copyText(shareUrl)}
                className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#273021] hover:bg-[#313c2a] border border-[#f5f0e0]/15 text-xs font-medium text-[#f7f4eb] whitespace-nowrap cursor-pointer"
              >
                {copiedUrl === shareUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#7bd389]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Local LAN / Wi-Fi URLs when running on home Wi-Fi */}
          {lanInfo && lanInfo.lanUrls.length > 0 && (
            <div>
              <div className="text-xs font-medium text-[#b5b6a6] mb-1.5">
                Same-network local addresses
              </div>
              <div className="space-y-1.5">
                {lanInfo.lanUrls.map((url) => {
                  const full = `${url}/?room=${encodeURIComponent(code)}`;
                  return (
                    <div key={url} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#12160f] border border-[#f5f0e0]/10">
                      <span className="text-xs font-mono-tab text-[#e8e5d8] truncate">{full}</span>
                      <button
                        type="button"
                        onClick={() => void copyText(full)}
                        className="text-xs text-[#d8a136] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedUrl === full ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Install App / APK Packaging */}
          <div className="pt-3 border-t border-[#f5f0e0]/10 space-y-3">
            <div className="flex items-center gap-2 text-xs font-medium text-[#f7f4eb]">
              <Smartphone className="w-4 h-4 text-[#d8a136]" />
              Install on Android or Package as APK
            </div>

            {isInstalled ? (
              <p className="text-xs text-[#9ed9a5]">
                Furrow Live is already installed on this device.
              </p>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={() => void install()}
                className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg bg-[#2f7a3e] hover:bg-[#388d49] text-[#f7f4eb] text-xs font-semibold transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Install Fullscreen App
              </button>
            ) : isIOS ? (
              <p className="text-xs text-[#b9baa9] leading-relaxed">
                On iPhone/iPad: tap <strong className="text-[#f7f4eb]">Share</strong> in Safari, then choose <strong className="text-[#f7f4eb]">Add to Home Screen</strong>.
              </p>
            ) : (
              <p className="text-xs text-[#b9baa9] leading-relaxed">
                On Android Chrome, open the browser menu and select <strong className="text-[#f7f4eb]">Install app</strong> for fullscreen play with touch controls.
              </p>
            )}

            <div className="rounded-lg bg-[#12160f] border border-[#f5f0e0]/10 p-3 text-[11px] text-[#a9ab9a] leading-relaxed">
              This workspace runs as a live web app rather than compiling native <span className="font-mono-tab text-[#e8e5d8]">.apk</span> binaries directly. A ready-to-use <span className="font-mono-tab text-[#e8e5d8]">capacitor.config.json</span> and fullscreen manifest are included so you can wrap the hosted URL into an Android APK with Capacitor or Bubblewrap (TWA).
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
