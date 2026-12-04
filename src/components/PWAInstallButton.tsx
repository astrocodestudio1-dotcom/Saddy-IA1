import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 rounded-md border border-[#00E5FF]/50 bg-[#00E5FF]/10 px-2.5 py-1 text-[11px] font-medium text-[#00E5FF] hover:bg-[#00E5FF]/20 transition-colors whitespace-nowrap"
      >
        <Download className="h-3 w-3" />
        <span>Instalar App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#152635] bg-[#0C1824] px-2.5 py-1 text-[11px] font-medium text-[#00E5FF] hover:border-[#00E5FF] transition-colors whitespace-nowrap"
        >
          <Smartphone className="h-3 w-3" />
          <span>Instalar iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-sm rounded-lg border border-[#152635] bg-[#0B1219] p-5 text-[#E2E8F0] shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#152635] pb-2.5">
                <h3 className="text-sm font-semibold text-[#00E5FF]">
                  Instalar en iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Cerrar guía iOS"
                  className="text-[#4A5D6E] hover:text-[#E2E8F0]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 text-xs text-[#E2E8F0] leading-relaxed">
                1. Pulsa el botón <strong>Compartir</strong> en la barra de Safari.
                <br />
                2. Desliza hacia abajo y elige{' '}
                <strong>Agregar a pantalla de inicio</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-md bg-[#00E5FF] py-2 text-xs font-semibold text-[#04070A]"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-md border border-amber-500/50 bg-[#0B1219] px-3 py-1.5 text-xs font-medium text-amber-300 shadow-lg">
      <WifiOff className="h-3.5 w-3.5" />
      <span>Sin conexión — usando datos locales en caché.</span>
    </div>
  );
};
