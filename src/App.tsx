import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Keyboard,
  QrCode,
  Send,
  Share2,
} from 'lucide-react';
import { Header } from './components/Header';
import { FileDropzone } from './components/FileDropzone';
import { QrDisplay } from './components/QrDisplay';
import { QrScanner } from './components/QrScanner';
import { CodeEntry } from './components/CodeEntry';
import { TransferView } from './components/TransferView';
import { LocalShareP2P } from './services/webrtc';
import {
  AppScreen,
  ConnectionStatus,
  DeviceType,
  PeerMeta,
  TransferFileItem,
  TransferRole,
} from './types';
import { detectDeviceName, detectDeviceType } from './utils/device';
import { clearQueuedFiles, loadQueuedFiles, saveQueuedFiles } from './utils/fileStore';

function makeFileId(file: File, idx: number): string {
  return `${Date.now()}-${idx}-${file.name}-${file.size}`;
}

export function App() {
  const [autoDeviceType] = useState<DeviceType>(() => detectDeviceType());
  const [deviceOverride, setDeviceOverride] = useState<DeviceType | null>(null);
  const deviceType: DeviceType = deviceOverride ?? autoDeviceType;
  const [deviceName] = useState<string>(() => detectDeviceName());

  const [screen, setScreen] = useState<AppScreen>(() => {
    try {
      const saved = sessionStorage.getItem('localshare_screen');
      if (saved === 'send-select' || saved === 'connect-join') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'home';
  });
  const [role, setRole] = useState<TransferRole>(() => {
    try {
      const saved = sessionStorage.getItem('localshare_role');
      if (saved === 'sender' || saved === 'receiver') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'sender';
  });
  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState<string>('');
  const [peer, setPeer] = useState<PeerMeta | null>(null);
  const [files, setFiles] = useState<TransferFileItem[]>([]);

  // Sub-tabs for connect screens
  const [joinMethod, setJoinMethod] = useState<'scan' | 'code'>(() =>
    detectDeviceType() === 'mobile' ? 'scan' : 'code'
  );
  const [receiveMode, setReceiveMode] = useState<'join' | 'host'>(() =>
    detectDeviceType() === 'desktop' ? 'host' : 'join'
  );

  const p2pRef = useRef<LocalShareP2P | null>(null);
  const pendingFilesRef = useRef<TransferFileItem[]>([]);
  const roleRef = useRef<TransferRole>(role);
  roleRef.current = role;

  useEffect(() => {
    pendingFilesRef.current = files;
  }, [files]);

  // Keep joinMethod aligned when deviceType changes
  useEffect(() => {
    if (deviceType === 'desktop') {
      setJoinMethod('code');
    } else {
      setJoinMethod('scan');
    }
  }, [deviceType]);

  const cleanupP2P = useCallback(() => {
    if (p2pRef.current) {
      p2pRef.current.disconnect();
      p2pRef.current = null;
    }
  }, []);

  const resetSession = useCallback(() => {
    cleanupP2P();
    setFiles((prev) => {
      prev.forEach((f) => {
        if (f.blobUrl) URL.revokeObjectURL(f.blobUrl);
      });
      return [];
    });
    setRoomCode('');
    setPeer(null);
    setStatus('idle');
    setErrorMsg(null);
    setScreen('home');
    void clearQueuedFiles();
  }, [cleanupP2P]);

  const createP2PInstance = useCallback(() => {
    cleanupP2P();
    const instance = new LocalShareP2P({
      onStatusChange: (nextStatus, err) => {
        setStatus(nextStatus);
        if (err) setErrorMsg(err);

        if (nextStatus === 'connected') {
          setErrorMsg(null);
          if (roleRef.current === 'sender') {
            if (pendingFilesRef.current.length > 0) {
              instance.queueFiles(pendingFilesRef.current);
              setScreen('transfer');
            } else {
              setScreen('send-select');
            }
          } else {
            setScreen('transfer');
          }
        }
      },
      onRoomCreated: (code) => {
        setRoomCode(code);
      },
      onPeerConnected: (connectedPeer) => {
        setPeer(connectedPeer);
        // Align local role opposite to host if we joined via URL/code
        if (connectedPeer.role === 'sender') {
          setRole('receiver');
        } else if (connectedPeer.role === 'receiver') {
          setRole('sender');
        }
      },
      onFileProgress: (updated) => {
        setFiles((prev) => {
          const exists = prev.some((f) => f.id === updated.id);
          if (!exists) {
            return [...prev, updated];
          }
          return prev.map((f) => (f.id === updated.id ? { ...f, ...updated } : f));
        });
      },
      onFileReceived: (completed) => {
        setFiles((prev) =>
          prev.map((f) => (f.id === completed.id ? { ...f, ...completed } : f))
        );
      },
      onAllTransfersComplete: () => {
        // Handled cleanly via per-file completed status
      },
    });
    p2pRef.current = instance;
    return instance;
  }, [cleanupP2P]);

  const startHostingRoom = useCallback(
    async (hostRole: TransferRole) => {
      setErrorMsg(null);
      setRole(hostRole);
      const p2p = createP2PInstance();
      try {
        await p2p.createRoom(hostRole, deviceType, deviceName);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to create room.');
      }
    },
    [createP2PInstance, deviceName, deviceType]
  );

  const joinExistingRoom = useCallback(
    async (code: string, preferredRole?: TransferRole) => {
      setErrorMsg(null);
      const p2p = createP2PInstance();
      try {
        await p2p.joinRoom(code, preferredRole, deviceType, deviceName);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to join room.');
      }
    },
    [createP2PInstance, deviceName, deviceType]
  );

  useEffect(() => {
    try {
      if (screen === 'send-select' || screen === 'connect-join' || screen === 'home') {
        sessionStorage.setItem('localshare_screen', screen);
      } else {
        sessionStorage.setItem('localshare_screen', 'home');
      }
      sessionStorage.setItem('localshare_role', role);
    } catch {
      // ignore storage errors
    }
  }, [screen, role]);

  // Handle ?code=12345 auto-join when scanned with native phone camera
  const joinExistingRoomRef = useRef(joinExistingRoom);
  joinExistingRoomRef.current = joinExistingRoom;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const codeParam = params.get('code');
    if (codeParam && /^\d{5,6}$/.test(codeParam.trim())) {
      const cleanCode = codeParam.trim();
      window.history.replaceState({}, '', window.location.pathname);
      setScreen('connect-join');
      void joinExistingRoomRef.current(cleanCode);
    } else if (screen === 'send-select') {
      void loadQueuedFiles().then((restored) => {
        if (restored.length > 0) {
          setFiles((prev) => (prev.length === 0 ? restored : prev));
        }
      });
    }
    return () => {
      cleanupP2P();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddFiles = (newFiles: File[]) => {
    const mapped: TransferFileItem[] = newFiles.map((file, idx) => ({
      id: makeFileId(file, idx),
      name: file.name,
      size: file.size,
      mimeType: file.type || 'application/octet-stream',
      progress: 0,
      transferredBytes: 0,
      speedBps: 0,
      status: 'queued',
      file,
    }));
    setFiles((prev) => {
      const next = [...prev, ...mapped];
      void saveQueuedFiles(next);
      return next;
    });
  };

  const handleRemoveFile = (id: string) => {
    setFiles((prev) => {
      const next = prev.filter((f) => f.id !== id);
      void saveQueuedFiles(next);
      return next;
    });
  };

  const handleSendMoreFiles = (newFiles: File[]) => {
    const mapped: TransferFileItem[] = newFiles.map((file, idx) => ({
      id: makeFileId(file, idx),
      name: file.name,
      size: file.size,
      mimeType: file.type || 'application/octet-stream',
      progress: 0,
      transferredBytes: 0,
      speedBps: 0,
      status: 'queued',
      file,
    }));
    setFiles((prev) => [...prev, ...mapped]);
    p2pRef.current?.queueFiles(mapped);
  };

  const handleStartSendHost = async () => {
    setScreen('connect-wait');
    await startHostingRoom('sender');
  };

  const handleStartSendJoin = () => {
    setRole('sender');
    setScreen('connect-join');
  };

  const handleEnterReceive = () => {
    setRole('receiver');
    setErrorMsg(null);
    if (deviceType === 'desktop') {
      // PC Receiver shows QR + Code by default, with Code Entry right beside it
      setReceiveMode('host');
      setScreen('connect-wait');
      void startHostingRoom('receiver');
    } else {
      // Mobile Receiver defaults to Scan QR / Enter Code
      setReceiveMode('join');
      setScreen('connect-join');
    }
  };

  const handleSwitchReceiveMode = (mode: 'join' | 'host') => {
    setReceiveMode(mode);
    setErrorMsg(null);
    if (mode === 'host') {
      setScreen('connect-wait');
      void startHostingRoom('receiver');
    } else {
      cleanupP2P();
      setRoomCode('');
      setStatus('idle');
      setScreen('connect-join');
    }
  };

  const isWideDesktop =
    deviceType === 'desktop' &&
    (screen === 'connect-wait' || screen === 'send-select' || screen === 'transfer');

  return (
    <div className="app-shell">
      <Header
        deviceType={deviceType}
        isOverridden={deviceOverride !== null}
        onToggleDeviceOverride={setDeviceOverride}
        onGoHome={resetSession}
      />

      <main className="main-stage">
        <div className={`stage-container ${isWideDesktop ? 'desktop-wide' : ''}`}>
          {errorMsg && (
            <div className="status-banner error" role="alert">
              <span>{errorMsg}</span>
            </div>
          )}

          {/* HOME SCREEN (matches screen1.png) */}
          {screen === 'home' && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: deviceType === 'mobile' ? 48 : 36,
                width: '100%',
                marginTop: deviceType === 'mobile' ? -28 : -16,
                paddingBottom: deviceType === 'mobile' ? 36 : 20,
              }}
            >
              <div className="focal-icon-wrap" style={{ marginBottom: deviceType === 'mobile' ? 12 : 4 }}>
                <Share2 size={126} strokeWidth={1.6} />
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 18,
                  width: '100%',
                }}
              >
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    setRole('sender');
                    setErrorMsg(null);
                    setScreen('send-select');
                  }}
                >
                  Send
                </button>

                <button
                  type="button"
                  className="btn-primary"
                  onClick={handleEnterReceive}
                >
                  Receive
                </button>
              </div>

              <p
                style={{
                  fontSize: '0.8rem',
                  color: '#C77DFF',
                  opacity: 0.78,
                  textAlign: 'center',
                  maxWidth: 300,
                }}
              >
                {deviceType === 'desktop'
                  ? 'Drag & drop files, pair via QR code on mobile or 5-digit code on desktop.'
                  : 'Tap Send to pick files or Receive to scan a QR code.'}
              </p>
            </div>
          )}

          {/* SEND FILE SELECTION (matches screen2.png on mobile, drag & drop on desktop) */}
          {screen === 'send-select' && (
            <div
              style={{
                width: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 20,
              }}
            >
              <div style={{ width: '100%', display: 'flex', justifyContent: 'flex-start' }}>
                <button type="button" className="btn-ghost" onClick={resetSession}>
                  <ArrowLeft size={16} />
                  Back
                </button>
              </div>

              {status === 'connected' && peer && (
                <div className="status-banner info">
                  <span className="pulse-dot" style={{ background: '#4ade80' }} />
                  <span>
                    Connected to {peer.deviceName}. Select files to send immediately.
                  </span>
                </div>
              )}

              <FileDropzone
                deviceType={deviceType}
                files={files}
                onAddFiles={handleAddFiles}
                onRemoveFile={handleRemoveFile}
              />

              {files.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 12,
                    width: '100%',
                  }}
                >
                  {status === 'connected' ? (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => {
                        p2pRef.current?.queueFiles(files);
                        setScreen('transfer');
                      }}
                    >
                      <Send size={18} />
                      <span>Send Now</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => void handleStartSendHost()}
                      >
                        <QrCode size={18} />
                        <span>
                          {deviceType === 'desktop' ? 'Show QR & Code' : 'Share QR & Code'}
                        </span>
                      </button>

                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={handleStartSendJoin}
                      >
                        {deviceType === 'mobile'
                          ? 'Or scan receiver QR / enter code'
                          : "Or enter receiver's 5-digit code"}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* CONNECT WAIT: SHOW QR + CODE (matches screen4.png) */}
          {screen === 'connect-wait' && (
            <div
              style={{
                width: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 20,
              }}
            >
              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    cleanupP2P();
                    setRoomCode('');
                    setStatus('idle');
                    setScreen(role === 'sender' ? 'send-select' : 'home');
                  }}
                >
                  <ArrowLeft size={16} />
                  Back
                </button>

                {role === 'receiver' && deviceType === 'mobile' && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => handleSwitchReceiveMode('join')}
                  >
                    Scan QR instead
                  </button>
                )}
              </div>

              {deviceType === 'desktop' && role === 'receiver' ? (
                /* Desktop Receive: side-by-side QR/Code for Mobile + Code Entry for Desktop-to-Desktop */
                <div className="desktop-grid">
                  <div
                    className="surface-card"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 16,
                    }}
                  >
                    <span
                      style={{
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                        color: '#C77DFF',
                      }}
                    >
                      Pair with Mobile or PC
                    </span>
                    {roomCode ? (
                      <QrDisplay code={roomCode} />
                    ) : (
                      <p style={{ color: '#C77DFF', fontSize: '0.9rem' }}>
                        Creating secure room...
                      </p>
                    )}
                  </div>

                  <div
                    className="surface-card"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 20,
                    }}
                  >
                    <div style={{ textAlign: 'center' }}>
                      <span
                        style={{
                          fontSize: '0.82rem',
                          fontWeight: 700,
                          letterSpacing: '0.08em',
                          textTransform: 'uppercase',
                          color: '#C77DFF',
                          display: 'block',
                          marginBottom: 6,
                        }}
                      >
                        Or Enter Sender&apos;s Code
                      </span>
                      <p style={{ fontSize: '0.8rem', color: '#C77DFF', opacity: 0.8 }}>
                        If the other PC already created a room, enter its 5-digit code here.
                      </p>
                    </div>
                    <CodeEntry
                      onSubmit={(code) => void joinExistingRoom(code, 'receiver')}
                      disabled={status === 'connecting-p2p'}
                    />
                  </div>
                </div>
              ) : (
                <div
                  className="surface-card"
                  style={{
                    maxWidth: 420,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 18,
                  }}
                >
                  <div className="status-banner info" style={{ justifyContent: 'center' }}>
                    <span className="pulse-dot" />
                    <span>
                      {status === 'connecting-p2p'
                        ? 'Establishing direct P2P connection...'
                        : role === 'sender'
                          ? 'Waiting for receiver to connect...'
                          : 'Waiting for sender to connect...'}
                    </span>
                  </div>

                  {roomCode ? (
                    <QrDisplay code={roomCode} />
                  ) : (
                    <p style={{ color: '#C77DFF', padding: '40px 0' }}>
                      Generating room code...
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* CONNECT JOIN: SCAN QR (mobile) OR ENTER 5-DIGIT CODE (all devices) */}
          {screen === 'connect-join' && (
            <div
              style={{
                width: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 20,
              }}
            >
              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    cleanupP2P();
                    setStatus('idle');
                    setScreen(role === 'sender' ? 'send-select' : 'home');
                  }}
                >
                  <ArrowLeft size={16} />
                  Back
                </button>

                {role === 'receiver' && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => handleSwitchReceiveMode(receiveMode === 'join' ? 'host' : 'join')}
                  >
                    Show my QR &amp; Code
                  </button>
                )}
              </div>

              <div
                className="surface-card"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 20,
                }}
              >
                {deviceType === 'mobile' && (
                  <div className="segmented-tabs">
                    <button
                      type="button"
                      className={`segmented-tab ${joinMethod === 'scan' ? 'active' : ''}`}
                      onClick={() => setJoinMethod('scan')}
                    >
                      <Camera size={15} />
                      Scan QR
                    </button>
                    <button
                      type="button"
                      className={`segmented-tab ${joinMethod === 'code' ? 'active' : ''}`}
                      onClick={() => setJoinMethod('code')}
                    >
                      <Keyboard size={15} />
                      Enter Code
                    </button>
                  </div>
                )}

                {deviceType === 'mobile' && joinMethod === 'scan' ? (
                  <>
                    <QrScanner
                      onCodeDetected={(code) => {
                        void joinExistingRoom(code, role);
                      }}
                    />
                    <p style={{ fontSize: '0.78rem', color: '#C77DFF', textAlign: 'center' }}>
                      Point camera at the QR code on the other device
                    </p>
                  </>
                ) : (
                  <>
                    <div style={{ textAlign: 'center' }}>
                      <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#E0AAFF' }}>
                        Enter 5-Digit Code
                      </h2>
                      <p style={{ fontSize: '0.82rem', color: '#C77DFF', marginTop: 4 }}>
                        Type the code shown on the other device
                      </p>
                    </div>
                    <CodeEntry
                      onSubmit={(code) => void joinExistingRoom(code, role)}
                      disabled={status === 'connecting-signal' || status === 'connecting-p2p'}
                    />
                  </>
                )}

                {(status === 'connecting-signal' || status === 'connecting-p2p') && (
                  <div className="status-banner info" style={{ justifyContent: 'center' }}>
                    <span className="pulse-dot" />
                    <span>Connecting to peer...</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ACTIVE TRANSFER VIEW */}
          {screen === 'transfer' && (
            <TransferView
              role={role}
              deviceType={deviceType}
              status={status}
              peer={peer}
              files={files}
              onSendMoreFiles={handleSendMoreFiles}
              onDisconnect={resetSession}
            />
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
