import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Link as LinkIcon } from 'lucide-react';
import { formatCodeSpaced } from '../utils/device';

interface QrDisplayProps {
  code: string;
  showUrlHint?: boolean;
}

export const QrDisplay: React.FC<QrDisplayProps> = ({ code, showUrlHint = true }) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [shareUrl, setShareUrl] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let active = true;

    async function buildQr() {
      let origin = window.location.origin;
      const hostname = window.location.hostname;

      if (hostname === 'localhost' || hostname === '127.0.0.1') {
        try {
          const res = await fetch('/api/network-info');
          if (res.ok) {
            const info = (await res.json()) as { primaryIp?: string };
            if (info.primaryIp && info.primaryIp !== 'localhost') {
              const port = window.location.port ? `:${window.location.port}` : '';
              origin = `${window.location.protocol}//${info.primaryIp}${port}`;
            }
          }
        } catch {
          // fallback to current origin
        }
      }

      const url = `${origin}/?code=${code}`;
      if (!active) return;
      setShareUrl(url);

      try {
        const dataUrl = await QRCode.toDataURL(url, {
          width: 220,
          margin: 1,
          color: {
            dark: '#10002B',
            light: '#FFFFFF',
          },
          errorCorrectionLevel: 'M',
        });
        if (active) setQrDataUrl(dataUrl);
      } catch {
        // ignore QR generation error
      }
    }

    if (code) {
      void buildQr();
    }

    return () => {
      active = false;
    };
  }, [code]);

  const copyText = async (text: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      }
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
      {qrDataUrl ? (
        <div className="qr-frame">
          <img
            src={qrDataUrl}
            alt={`QR Code for room ${code}`}
            width={196}
            height={196}
            style={{ display: 'block', borderRadius: 6 }}
          />
        </div>
      ) : (
        <div
          className="qr-frame"
          style={{ width: 224, height: 224, background: '#240046', color: '#C77DFF' }}
        >
          Generating QR...
        </div>
      )}

      <div className="code-display">
        <span className="code-label">CODE:</span>
        <span>{formatCodeSpaced(code)}</span>
      </div>

      <div
        style={{
          display: 'flex',
          gap: 10,
          flexWrap: 'nowrap',
          justifyContent: 'center',
          width: '100%',
          maxWidth: 280,
        }}
      >
        <button
          type="button"
          className="btn-secondary"
          style={{ flex: 1, height: 38, fontSize: '0.76rem', padding: '0 10px', whiteSpace: 'nowrap' }}
          onClick={() => void copyText(code, 'code')}
        >
          {copiedCode ? <Check size={15} /> : <Copy size={15} />}
          {copiedCode ? 'Copied' : 'Copy Code'}
        </button>

        {shareUrl && (
          <button
            type="button"
            className="btn-secondary"
            style={{ flex: 1, height: 38, fontSize: '0.76rem', padding: '0 10px', whiteSpace: 'nowrap' }}
            onClick={() => void copyText(shareUrl, 'link')}
          >
            {copiedLink ? <Check size={15} /> : <LinkIcon size={15} />}
            {copiedLink ? 'Link Copied' : 'Copy Link'}
          </button>
        )}
      </div>

      {showUrlHint && shareUrl && (
        <p style={{ fontSize: '0.75rem', color: '#C77DFF', textAlign: 'center', opacity: 0.85, maxWidth: 290 }}>
          Scan with your phone&apos;s camera or LocalShare scanner, or enter the 5-digit code on the other device.
        </p>
      )}
    </div>
  );
};
