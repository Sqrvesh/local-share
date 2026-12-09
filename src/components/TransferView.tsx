import React, { useRef } from 'react';
import {
  CheckCircle2,
  CloudDownload,
  Download,
  File as FileIcon,
  Laptop,
  Plus,
  Smartphone,
} from 'lucide-react';
import {
  ConnectionStatus,
  DeviceType,
  PeerMeta,
  TransferFileItem,
  TransferRole,
} from '../types';
import { formatBytes, formatSpeed } from '../utils/device';

interface TransferViewProps {
  role: TransferRole;
  deviceType: DeviceType;
  status: ConnectionStatus;
  peer: PeerMeta | null;
  files: TransferFileItem[];
  onSendMoreFiles: (files: File[]) => void;
  onDisconnect: () => void;
}

export const TransferView: React.FC<TransferViewProps> = ({
  role,
  status,
  peer,
  files,
  onSendMoreFiles,
  onDisconnect,
}) => {
  const addInputRef = useRef<HTMLInputElement | null>(null);

  const completedReceives = files.filter(
    (f) => f.status === 'completed' && f.blobUrl
  );
  const allCompleted =
    files.length > 0 && files.every((f) => f.status === 'completed');

  const triggerDownload = (item: TransferFileItem) => {
    if (!item.blobUrl) return;
    const a = document.createElement('a');
    a.href = item.blobUrl;
    a.download = item.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const downloadAll = () => {
    completedReceives.forEach((item, idx) => {
      setTimeout(() => triggerDownload(item), idx * 180);
    });
  };

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20 }}>
      {/* Peer status bar */}
      <div className="status-banner info" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="pulse-dot" style={{ background: status === 'connected' ? '#4ade80' : '#C77DFF' }} />
          {peer?.deviceType === 'mobile' ? <Smartphone size={16} /> : <Laptop size={16} />}
          <span>
            {status === 'connected'
              ? `Connected to ${peer?.deviceName || 'Peer'}`
              : 'Connecting P2P channel...'}
          </span>
        </div>
        <span style={{ fontSize: '0.75rem', opacity: 0.85, textTransform: 'uppercase' }}>
          {role === 'sender' ? 'Sending' : 'Receiving'}
        </span>
      </div>

      {/* Receiver empty waiting state or prominent Download icon (screen3.png) */}
      {role === 'receiver' && files.length === 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, padding: '24px 0' }}>
          <div className="focal-icon-wrap">
            <CloudDownload size={112} strokeWidth={1.7} />
          </div>
          <p style={{ fontSize: '0.95rem', color: '#C77DFF', textAlign: 'center' }}>
            Connected! Waiting for sender to start transfer...
          </p>
        </div>
      )}

      {/* File Transfer List */}
      {files.length > 0 && (
        <div className="surface-card" style={{ padding: 18 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 14,
            }}
          >
            <span style={{ fontSize: '0.88rem', fontWeight: 700, color: '#E0AAFF' }}>
              {allCompleted
                ? role === 'sender'
                  ? 'Transfer Complete'
                  : 'Ready to Download'
                : role === 'sender'
                  ? 'Sending Files...'
                  : 'Receiving Files...'}
            </span>
            <span style={{ fontSize: '0.78rem', color: '#C77DFF' }}>
              {files.filter((f) => f.status === 'completed').length} / {files.length}
            </span>
          </div>

          <div className="file-list" style={{ maxHeight: 340 }}>
            {files.map((item) => (
              <div
                key={item.id}
                className="file-row"
                style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {item.status === 'completed' ? (
                    <CheckCircle2 size={18} color="#4ade80" style={{ flexShrink: 0 }} />
                  ) : (
                    <FileIcon size={18} color="#9D4EDD" style={{ flexShrink: 0 }} />
                  )}
                  <div className="file-info">
                    <div className="file-name">{item.name}</div>
                    <div className="file-meta">
                      {formatBytes(item.transferredBytes)} / {formatBytes(item.size)}
                      {item.status === 'transferring' && item.speedBps > 0
                        ? ` • ${formatSpeed(item.speedBps)}`
                        : item.status === 'completed'
                          ? ' • Done'
                          : ''}
                    </div>
                  </div>
                  {role === 'receiver' && item.status === 'completed' && item.blobUrl && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ height: 34, padding: '0 12px', fontSize: '0.74rem' }}
                      onClick={() => triggerDownload(item)}
                    >
                      <Download size={14} />
                      Save
                    </button>
                  )}
                </div>

                {item.status !== 'completed' && (
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${Math.min(100, item.progress)}%` }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Receiver primary DOWNLOAD button (matches screen3.png) */}
      {role === 'receiver' && completedReceives.length > 0 && (
        <button type="button" className="btn-primary" onClick={downloadAll}>
          <Download size={18} />
          <span>{completedReceives.length > 1 ? 'Download All' : 'Download'}</span>
        </button>
      )}

      {/* Sender can send additional files in the same connected session */}
      {role === 'sender' && status === 'connected' && (
        <>
          <input
            ref={addInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              const list = e.target.files ? Array.from(e.target.files) : [];
              if (list.length > 0) onSendMoreFiles(list);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn-secondary"
            onClick={() => addInputRef.current?.click()}
          >
            <Plus size={16} />
            Send More Files
          </button>
        </>
      )}

      <button type="button" className="btn-ghost" onClick={onDisconnect}>
        End Session
      </button>
    </div>
  );
};
