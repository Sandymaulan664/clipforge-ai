import { WifiOff, Smartphone, HardDrive } from 'lucide-react';

export default function TopBar({ capabilities, online, installPrompt, onInstall }) {
  const ramLabel = capabilities?.ramGb ? `${capabilities.ramGb} GB` : 'RAM --';

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">
          <img src="./icon-192.png" alt="CLIPFORGE AI" />
        </div>
        <div>
          <div className="brand-name">CLIPFORGE AI</div>
          <div className="brand-sub">Auto Shorts · Lokal Rp0</div>
        </div>
      </div>

      <div className="topbar-meta">
        {!online && (
          <span className="status-chip warn" title="Berjalan offline">
            <WifiOff size={12} /> Offline
          </span>
        )}
        {installPrompt && (
          <button
            id="btn-install-pwa"
            className="status-chip accent"
            style={{ cursor: 'pointer', border: '1px solid rgba(232,93,63,0.4)' }}
            onClick={onInstall}
            title="Pasang sebagai aplikasi Android PWA"
          >
            <Smartphone size={12} /> Pasang
          </button>
        )}
        <span className="status-chip" title="RAM perangkat yang dilaporkan browser">
          <HardDrive size={12} /> {ramLabel}
        </span>
      </div>
    </header>
  );
}
