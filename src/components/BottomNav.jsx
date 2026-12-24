import { Upload, Sparkles, PlaySquare, Download } from 'lucide-react';

const NAV_ITEMS = [
  { id: 'studio', label: 'Studio', icon: Upload },
  { id: 'analysis', label: 'Analisis', icon: Sparkles },
  { id: 'preview', label: 'Preview', icon: PlaySquare },
  { id: 'export', label: 'Ekspor', icon: Download },
];

export default function BottomNav({ activeTab, onChange, hasAnalysis, hasWarning, isApproved }) {
  return (
    <nav className="bottom-nav" aria-label="Navigasi utama">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        let dot = null;
        if (item.id === 'analysis' && hasAnalysis) {
          dot = hasWarning ? 'warn' : 'ok';
        } else if (item.id === 'export' && isApproved) {
          dot = 'ok';
        }
        return (
          <button
            key={item.id}
            id={`nav-${item.id}`}
            className={`nav-item ${active ? 'active' : ''}`}
            onClick={() => onChange(item.id)}
            aria-current={active ? 'page' : undefined}
          >
            <Icon size={19} strokeWidth={active ? 2.2 : 1.8} />
            <span>{item.label}</span>
            {dot && <span className={`nav-dot ${dot === 'warn' ? 'warn' : ''}`} />}
          </button>
        );
      })}
    </nav>
  );
}
