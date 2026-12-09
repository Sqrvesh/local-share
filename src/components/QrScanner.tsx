import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, ImagePlus, RefreshCw } from 'lucide-react';

interface QrScannerProps {
  onCodeDetected: (code: string) => void;
}

export function extractRoomCode(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{5,6}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    const param = url.searchParams.get('code');
    if (param && /^\d{5,6}$/.test(param.trim())) {
      return param.trim();
    }
  } catch {
    // not a URL
  }
  const match = trimmed.match(/code=(\d{5,6})/);
  if (match) return match[1];
  return null;
}

export const QrScanner: React.FC<QrScannerProps> = ({ onCodeDetected }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'unavailable'>('starting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const onCodeDetectedRef = useRef(onCodeDetected);
  onCodeDetectedRef.current = onCodeDetected;
  const detectedRef = useRef(false);

  useEffect(() => {
    detectedRef.current = false;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let rafId = 0;

    async function startCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraState('unavailable');
        setErrorMsg('Live camera requires HTTPS on mobile browsers. Use photo scan below or your phone camera app.');
        return;
      }

      setCameraState('starting');
      setErrorMsg(null);

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setCameraState('active');

        const scanFrame = () => {
          if (cancelled) return;
          const vid = videoRef.current;
          const canvas = canvasRef.current;
          if (vid && canvas && vid.readyState === vid.HAVE_ENOUGH_DATA) {
            const width = vid.videoWidth;
            const height = vid.videoHeight;
            if (width > 0 && height > 0) {
              canvas.width = width;
              canvas.height = height;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(vid, 0, 0, width, height);
                const imgData = ctx.getImageData(0, 0, width, height);
                const result = jsQR(imgData.data, width, height, {
                  inversionAttempts: 'dontInvert',
                });
                if (result?.data) {
                  const code = extractRoomCode(result.data);
                  if (code && !detectedRef.current) {
                    detectedRef.current = true;
                    onCodeDetectedRef.current(code);
                    return;
                  }
                }
              }
            }
          }
          rafId = requestAnimationFrame(scanFrame);
        };

        rafId = requestAnimationFrame(scanFrame);
      } catch {
        if (!cancelled) {
          setCameraState('unavailable');
          setErrorMsg('Camera access unavailable. You can snap a photo of the QR code or enter the code manually.');
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [retryToken]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    const url = URL.createObjectURL(file);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Could not load image'));
        image.src = url;
      });

      // 1. Try native BarcodeDetector if supported (handles glare/angles/high-res well)
      if ('BarcodeDetector' in window) {
        try {
          const Detector = (
            window as unknown as {
              BarcodeDetector: new (opts: { formats: string[] }) => {
                detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
              };
            }
          ).BarcodeDetector;
          const detector = new Detector({ formats: ['qr_code'] });
          const barcodes = await detector.detect(img);
          for (const barcode of barcodes) {
            if (barcode.rawValue) {
              const code = extractRoomCode(barcode.rawValue);
              if (code) {
                onCodeDetected(code);
                return;
              }
            }
          }
        } catch {
          // fall through to jsQR
        }
      }

      // 2. Multi-scale jsQR fallback (downscaling smooths screen moire on 12MP+ phone photos)
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        const maxSizes = [1024, 640, 1600];
        for (const maxDim of maxSizes) {
          const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
          const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
          const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
          canvas.width = w;
          canvas.height = h;
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const data = ctx.getImageData(0, 0, w, h);
          const result = jsQR(data.data, w, h, { inversionAttempts: 'attemptBoth' });
          if (result?.data) {
            const code = extractRoomCode(result.data);
            if (code) {
              onCodeDetected(code);
              return;
            }
          }
        }
      }

      setErrorMsg('No valid LocalShare QR code found in that image. Try getting closer or enter the 5-digit code.');
    } catch {
      setErrorMsg('Failed to read that image. Please try again or enter the 5-digit code.');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, width: '100%' }}>
      {cameraState !== 'unavailable' ? (
        <div className="scanner-box">
          <video ref={videoRef} className="scanner-video" playsInline muted />
          <div className="scanner-reticle" />
          {cameraState === 'starting' && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#E0AAFF',
                fontSize: '0.85rem',
                background: 'rgba(16, 0, 43, 0.75)',
              }}
            >
              Starting camera...
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            width: '100%',
            padding: '22px 16px',
            borderRadius: 14,
            background: '#10002B',
            border: '1px dashed rgba(199, 125, 255, 0.4)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 12,
            textAlign: 'center',
          }}
        >
          <Camera size={34} color="#7B2CBF" />
          <p style={{ fontSize: '0.82rem', color: '#C77DFF', lineHeight: 1.45 }}>
            {errorMsg}
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 40, fontSize: '0.8rem' }}
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus size={16} />
              Take Photo of QR
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setRetryToken((n) => n + 1)}
            >
              <RefreshCw size={14} />
              Retry Camera
            </button>
          </div>
        </div>
      )}

      {cameraState === 'active' && (
        <button
          type="button"
          className="btn-ghost"
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlus size={15} />
          Or upload QR image
        </button>
      )}

      <canvas ref={canvasRef} style={{ display: 'none' }} />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handlePhotoUpload}
        style={{ display: 'none' }}
      />
    </div>
  );
};
