import React, { useRef, useState } from 'react';
import { CloudUpload, File as FileIcon, Plus, Trash2 } from 'lucide-react';
import { DeviceType, TransferFileItem } from '../types';
import { formatBytes } from '../utils/device';

interface FileDropzoneProps {
  deviceType: DeviceType;
  files: TransferFileItem[];
  onAddFiles: (newFiles: File[]) => void;
  onRemoveFile: (id: string) => void;
}

export const FileDropzone: React.FC<FileDropzoneProps> = ({
  deviceType,
  files,
  onAddFiles,
  onRemoveFile,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files ? Array.from(e.target.files) : [];
    if (selected.length > 0) {
      onAddFiles(selected);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const dropped = Array.from(e.dataTransfer.files);
    if (dropped.length > 0) {
      onAddFiles(dropped);
    }
  };

  const totalSize = files.reduce((acc, f) => acc + f.size, 0);

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20 }}>
      <input
        ref={inputRef}
        type="file"
        multiple
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />

      {deviceType === 'desktop' ? (
        <div
          className={`dropzone ${isDragging ? 'dragging' : ''}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
        >
          <div className="focal-icon-wrap active">
            <CloudUpload size={72} strokeWidth={1.6} />
          </div>
          <div>
            <p style={{ fontSize: '1.05rem', fontWeight: 600, color: '#E0AAFF' }}>
              {isDragging ? 'Drop files here' : 'Drag & drop files here'}
            </p>
            <p style={{ fontSize: '0.84rem', color: '#C77DFF', marginTop: 4 }}>
              or click to browse from your computer
            </p>
          </div>
        </div>
      ) : (
        /* Mobile: matches screen2.png aesthetic */
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 28,
            width: '100%',
            marginTop: files.length === 0 ? -16 : 0,
            marginBottom: files.length === 0 ? 44 : 0,
          }}
        >
          {files.length === 0 && (
            <div className="focal-icon-wrap" style={{ marginBottom: 12 }}>
              <CloudUpload size={118} strokeWidth={1.7} />
            </div>
          )}

          <button
            type="button"
            className="btn-primary"
            onClick={() => inputRef.current?.click()}
          >
            {files.length > 0 ? <Plus size={18} /> : null}
            <span>{files.length > 0 ? 'Add More Files' : 'Upload Files'}</span>
          </button>
        </div>
      )}

      {files.length > 0 && (
        <div className="surface-card" style={{ padding: 16 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 12,
              fontSize: '0.82rem',
              color: '#C77DFF',
            }}
          >
            <span>
              {files.length} {files.length === 1 ? 'file' : 'files'} selected
            </span>
            <span>{formatBytes(totalSize)}</span>
          </div>

          <div className="file-list">
            {files.map((item) => (
              <div key={item.id} className="file-row">
                <FileIcon size={18} color="#9D4EDD" style={{ flexShrink: 0 }} />
                <div className="file-info">
                  <div className="file-name">{item.name}</div>
                  <div className="file-meta">{formatBytes(item.size)}</div>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${item.name}`}
                  onClick={() => onRemoveFile(item.id)}
                  style={{
                    padding: 6,
                    borderRadius: 8,
                    color: '#C77DFF',
                    display: 'flex',
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
