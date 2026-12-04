import React from 'react';
import { MonitorDown, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, install } = usePWAInstall();

  if (isInstalled || !isInstallable) return null;

  return (
    <button
      type="button"
      onClick={() => void install()}
      className="inline-flex items-center gap-1.5 rounded-md border border-[#00E5FF]/50 bg-[#00E5FF]/10 px-2.5 py-1 text-[11px] font-medium text-[#00E5FF] hover:bg-[#00E5FF]/20 transition-colors whitespace-nowrap"
    >
      <MonitorDown className="h-3 w-3" />
      <span>Instalar en Laptop</span>
    </button>
  );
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
