import React, { useEffect, useState } from 'react';
import { Laptop, Menu, RotateCcw, Smartphone, X } from 'lucide-react';
import { DeviceType } from '../types';
import { getSignalingHttpUrl } from '../config';

interface HeaderProps {
  deviceType: DeviceType;
  isOverridden: boolean;
  onToggleDeviceOverride: (next: DeviceType | null) => void;
  onGoHome: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  deviceType,
  isOverridden,
  onToggleDeviceOverride,
  onGoHome,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [serverOnline, setServerOnline] = useState<'checking' | 'online' | 'offline'>('checking');

  useEffect(() => {
    if (!drawerOpen) return;
    let active = true;
    setServerOnline('checking');
    fetch(`${getSignalingHttpUrl()}/api/health`)
      .then((res) => {
        if (active) setServerOnline(res.ok ? 'online' : 'offline');
      })
      .catch(() => {
        if (active) setServerOnline('offline');
      });
    return () => {
      active = false;
    };
  }, [drawerOpen]);

  return (
    <>
      <header className="top-header">
        <button type="button" className="brand-btn" onClick={onGoHome}>
          <span>LocalShare</span>
        </button>

        <div className="header-right">
          <button
            type="button"
            className="menu-btn"
            aria-label="Open menu"
            onClick={() => setDrawerOpen(true)}
          >
            <Menu size={22} />
          </button>
        </div>
      </header>

      {drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '1.1rem', fontWeight: 700, color: '#E0AAFF' }}>
                LocalShare
              </span>
              <button
                type="button"
                className="menu-btn"
                aria-label="Close menu"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={20} />
              </button>
            </div>

            <div
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                background: '#10002B',
                border: '1px solid rgba(157, 78, 221, 0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '0.84rem',
              }}
            >
              <span style={{ color: '#C77DFF' }}>Signaling Server</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 600 }}>
                {/*<span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    backgroundColor:
                      serverOnline === 'online'
                        ? '#4ade80'
                        : serverOnline === 'offline'
                          ? '#f87171'
                          : '#C77DFF',
                  }}
                />*/}
                <span
                  style={{
                    color:
                      serverOnline === 'online'
                        ? '#86efac'
                        : serverOnline === 'offline'
                          ? '#fca5a5'
                          : '#E0AAFF',
                    marginRight: "10px"
                  }}
                >
                  {serverOnline === 'online'
                    ? 'Online'
                    : serverOnline === 'offline'
                      ? 'Offline'
                      : 'Checking...'}
                </span>
              </span>
            </div>

            <div
              style={{
                padding: 14,
                borderRadius: 12,
                background: '#10002B',
                border: '1px solid rgba(157, 78, 221, 0.25)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#C77DFF', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                Device Mode
              </span>
              <div className="segmented-tabs">
                <button
                  type="button"
                  className={`segmented-tab ${deviceType === 'desktop' ? 'active' : ''}`}
                  onClick={() => onToggleDeviceOverride('desktop')}
                >
                  <Laptop size={15} />
                  Desktop
                </button>
                <button
                  type="button"
                  className={`segmented-tab ${deviceType === 'mobile' ? 'active' : ''}`}
                  onClick={() => onToggleDeviceOverride('mobile')}
                >
                  <Smartphone size={15} />
                  Mobile
                </button>
              </div>
              {isOverridden && (
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ alignSelf: 'flex-start', padding: '4px 8px', fontSize: '0.76rem' }}
                  onClick={() => onToggleDeviceOverride(null)}
                >
                  Reset to auto-detect
                </button>
              )}
            </div>

            <div
              style={{
                padding: 14,
                borderRadius: 12,
                background: 'rgba(16, 0, 43, 0.55)',
                border: '1px solid rgba(157, 78, 221, 0.18)',
                fontSize: '0.84rem',
                color: '#C77DFF',
                lineHeight: 1.55,
              }}
            >
              <strong style={{ color: '#E0AAFF', display: 'block', marginBottom: 6 }}>
                Direct P2P over WebRTC
              </strong>
              Files stream directly between your devices on the network without being uploaded to any server.
            </div>

            <button
              type="button"
              className="btn-secondary"
              style={{ marginTop: 'auto' }}
              onClick={() => {
                setDrawerOpen(false);
                onGoHome();
              }}
            >
              <RotateCcw size={16} />
              New Session
            </button>
          </div>
        </div>
      )}
    </>
  );
};
