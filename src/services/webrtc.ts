import {
  ConnectionStatus,
  DeviceType,
  PeerMeta,
  TransferFileItem,
  TransferRole,
} from '../types';
import { getSignalingHttpUrl, getSignalingWsUrl } from '../config';

const CHUNK_SIZE = 64 * 1024; // 64 KB — optimal cross-browser SCTP chunk size
const BUFFER_LOW_THRESHOLD = 512 * 1024; // 512 KB
const MAX_BUFFERED_AMOUNT = 2 * 1024 * 1024; // 2 MB

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export interface P2PEvents {
  onStatusChange: (status: ConnectionStatus, error?: string) => void;
  onRoomCreated: (code: string) => void;
  onPeerConnected: (peer: PeerMeta) => void;
  onFileProgress: (file: TransferFileItem) => void;
  onFileReceived: (file: TransferFileItem) => void;
  onAllTransfersComplete: () => void;
}

interface IncomingFileState {
  item: TransferFileItem;
  chunks: BlobPart[];
  receivedBytes: number;
  startTime: number;
  lastUiUpdate: number;
}

export class LocalShareP2P {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private roomCode: string | null = null;
  private isHost = false;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private incomingFile: IncomingFileState | null = null;
  private events: P2PEvents;
  private sendQueue: TransferFileItem[] = [];
  private isSending = false;
  private destroyed = false;
  private iceServers: RTCIceServer[] = DEFAULT_ICE_SERVERS;
  private iceLoaded = false;

  constructor(events: P2PEvents) {
    this.events = events;
  }

  private getWsUrl(): string {
    return getSignalingWsUrl();
  }

  private async loadIceServers(): Promise<void> {
    if (this.iceLoaded) return;
    this.iceLoaded = true;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(`${getSignalingHttpUrl()}/api/ice-servers`, {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as { iceServers?: RTCIceServer[] };
        if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          this.iceServers = data.iceServers;
        }
      }
    } catch {
      // keep default STUN servers
    }
  }

  private openWsOnce(): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      let opened = false;
      const ws = new WebSocket(this.getWsUrl());
      this.ws = ws;

      const timeout = setTimeout(() => {
        if (!opened) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error('Signaling server timed out.'));
        }
      }, 12000);

      ws.onopen = () => {
        opened = true;
        clearTimeout(timeout);
        resolve(ws);
      };
      ws.onerror = () => {
        clearTimeout(timeout);
        if (!opened) {
          reject(new Error('Unable to reach signaling server.'));
        }
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        // Only report signaling drop if we haven't already established the P2P DataChannel
        if (!this.destroyed && opened && this.roomCode && this.dc?.readyState !== 'open') {
          this.events.onStatusChange('disconnected', 'Signaling connection closed.');
        }
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          void this.handleSignalMessage(msg);
        } catch {
          // ignore malformed messages
        }
      };
    });
  }

  private async connectWs(): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return this.ws;
    }

    this.events.onStatusChange('connecting-signal');
    void this.loadIceServers();

    try {
      return await this.openWsOnce();
    } catch (firstErr) {
      if (this.destroyed) throw firstErr;
      // Retry once after 1.5s (handles Render cold-starts or brief mobile network handshakes)
      await new Promise((r) => setTimeout(r, 1500));
      if (this.destroyed) throw firstErr;
      try {
        return await this.openWsOnce();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach signaling server.';
        this.events.onStatusChange('error', msg);
        throw new Error(msg);
      }
    }
  }

  public async createRoom(
    role: TransferRole,
    deviceType: DeviceType,
    deviceName: string
  ): Promise<void> {
    this.isHost = true;
    const ws = await this.connectWs();
    ws.send(
      JSON.stringify({
        type: 'create-room',
        role,
        deviceType,
        deviceName,
      })
    );
  }

  public async joinRoom(
    code: string,
    role: TransferRole | undefined,
    deviceType: DeviceType,
    deviceName: string
  ): Promise<void> {
    this.isHost = false;
    const cleanCode = code.replace(/\s+/g, '').trim();
    this.roomCode = cleanCode;
    const ws = await this.connectWs();
    ws.send(
      JSON.stringify({
        type: 'join-room',
        code: cleanCode,
        role,
        deviceType,
        deviceName,
      })
    );
  }

  private sendSignal(data: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.roomCode) {
      this.ws.send(
        JSON.stringify({
          type: 'signal',
          code: this.roomCode,
          data,
        })
      );
    }
  }

  private createPeerConnection(): RTCPeerConnection {
    if (this.pc) {
      this.pc.close();
    }
    const pc = new RTCPeerConnection({
      iceServers: this.iceServers,
      iceCandidatePoolSize: 10,
    });
    this.pc = pc;
    this.pendingCandidates = [];

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.sendSignal({
          kind: 'ice-candidate',
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === 'connected') {
        this.events.onStatusChange('connected');
      } else if (state === 'failed') {
        if (!this.destroyed) {
          this.events.onStatusChange(
            'error',
            'Direct P2P connection failed across networks (strict NAT/firewall). A TURN relay is needed.'
          );
        }
      } else if (state === 'closed') {
        if (!this.destroyed) {
          this.events.onStatusChange('disconnected', 'Peer connection closed.');
        }
      }
    };

    if (!this.isHost) {
      pc.ondatachannel = (event) => {
        this.setupDataChannel(event.channel);
      };
    }

    return pc;
  }

  private setupDataChannel(dc: RTCDataChannel) {
    this.dc = dc;
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = BUFFER_LOW_THRESHOLD;

    dc.onopen = () => {
      this.events.onStatusChange('connected');
      if (this.sendQueue.length > 0 && !this.isSending) {
        void this.processSendQueue();
      }
    };

    dc.onclose = () => {
      if (!this.destroyed) {
        this.events.onStatusChange('disconnected', 'Transfer channel closed.');
      }
    };

    dc.onerror = () => {
      if (!this.destroyed) {
        this.events.onStatusChange('error', 'DataChannel error occurred.');
      }
    };

    dc.onmessage = (event) => {
      if (typeof event.data === 'string') {
        this.handleControlMessage(event.data);
      } else if (event.data instanceof ArrayBuffer) {
        this.handleBinaryChunk(event.data);
      } else if (event.data instanceof Blob) {
        void event.data.arrayBuffer().then((buf) => this.handleBinaryChunk(buf));
      }
    };
  }

  private async handleSignalMessage(msg: Record<string, unknown>) {
    const type = msg.type as string;

    if (type === 'room-created') {
      this.roomCode = msg.code as string;
      this.events.onRoomCreated(this.roomCode);
      this.events.onStatusChange('waiting-peer');
      return;
    }

    if (type === 'room-joined') {
      this.roomCode = msg.code as string;
      this.events.onStatusChange('connecting-p2p');
      this.events.onPeerConnected({
        role: msg.hostRole as TransferRole,
        deviceType: msg.hostDeviceType as DeviceType,
        deviceName: (msg.hostDeviceName as string) || 'Peer Device',
      });
      this.createPeerConnection();
      return;
    }

    if (type === 'peer-joined') {
      this.events.onStatusChange('connecting-p2p');
      this.events.onPeerConnected({
        role: msg.role as TransferRole,
        deviceType: msg.deviceType as DeviceType,
        deviceName: (msg.deviceName as string) || 'Peer Device',
      });

      const pc = this.createPeerConnection();
      const dc = pc.createDataChannel('localshare-files', { ordered: true });
      this.setupDataChannel(dc);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.sendSignal({ kind: 'offer', sdp: pc.localDescription });
      return;
    }

    if (type === 'signal') {
      const data = msg.data as Record<string, unknown>;
      if (!data) return;

      const pc = this.pc || this.createPeerConnection();

      if (data.kind === 'offer') {
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
        await this.flushCandidates(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.sendSignal({ kind: 'answer', sdp: pc.localDescription });
      } else if (data.kind === 'answer') {
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
        await this.flushCandidates(pc);
      } else if (data.kind === 'ice-candidate' && data.candidate) {
        const candidate = data.candidate as RTCIceCandidateInit;
        if (pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } else {
          this.pendingCandidates.push(candidate);
        }
      }
      return;
    }

    if (type === 'peer-left') {
      this.events.onStatusChange('disconnected', (msg.reason as string) || 'Peer disconnected.');
      return;
    }

    if (type === 'error') {
      this.events.onStatusChange('error', (msg.message as string) || 'Connection error.');
    }
  }

  private async flushCandidates(pc: RTCPeerConnection) {
    while (this.pendingCandidates.length > 0) {
      const candidate = this.pendingCandidates.shift();
      if (candidate) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // ignore stale candidate
        }
      }
    }
  }

  private handleControlMessage(raw: string) {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.type === 'file-start') {
      const item: TransferFileItem = {
        id: msg.id as string,
        name: msg.name as string,
        size: Number(msg.size) || 0,
        mimeType: (msg.mimeType as string) || 'application/octet-stream',
        progress: 0,
        transferredBytes: 0,
        speedBps: 0,
        status: 'transferring',
      };
      this.incomingFile = {
        item,
        chunks: [],
        receivedBytes: 0,
        startTime: performance.now(),
        lastUiUpdate: 0,
      };
      this.events.onFileProgress({ ...item });
      return;
    }

    if (msg.type === 'file-end') {
      if (!this.incomingFile) return;
      const { item, chunks, startTime } = this.incomingFile;
      const blob = new Blob(chunks, { type: item.mimeType });
      const blobUrl = URL.createObjectURL(blob);
      const elapsedSec = Math.max((performance.now() - startTime) / 1000, 0.01);
      const completed: TransferFileItem = {
        ...item,
        progress: 100,
        transferredBytes: item.size,
        speedBps: item.size / elapsedSec,
        status: 'completed',
        blobUrl,
      };
      this.incomingFile = null;
      this.events.onFileProgress(completed);
      this.events.onFileReceived(completed);
      return;
    }

    if (msg.type === 'all-done') {
      this.events.onAllTransfersComplete();
    }
  }

  private handleBinaryChunk(buffer: ArrayBuffer) {
    if (!this.incomingFile) return;
    const state = this.incomingFile;
    state.chunks.push(buffer);
    state.receivedBytes += buffer.byteLength;

    const now = performance.now();
    if (now - state.lastUiUpdate >= 80 || state.receivedBytes >= state.item.size) {
      state.lastUiUpdate = now;
      const elapsedSec = Math.max((now - state.startTime) / 1000, 0.01);
      const progress = state.item.size > 0
        ? Math.min(99.9, (state.receivedBytes / state.item.size) * 100)
        : 100;

      state.item = {
        ...state.item,
        transferredBytes: state.receivedBytes,
        progress,
        speedBps: state.receivedBytes / elapsedSec,
      };
      this.events.onFileProgress({ ...state.item });
    }
  }

  public queueFiles(files: TransferFileItem[]) {
    this.sendQueue.push(...files);
    if (this.dc && this.dc.readyState === 'open' && !this.isSending) {
      void this.processSendQueue();
    }
  }

  private waitForBufferLow(dc: RTCDataChannel): Promise<void> {
    return new Promise((resolve, reject) => {
      if (dc.bufferedAmount <= BUFFER_LOW_THRESHOLD) {
        resolve();
        return;
      }
      const onLow = () => {
        cleanup();
        resolve();
      };
      const onClose = () => {
        cleanup();
        reject(new Error('DataChannel closed during transfer'));
      };
      const cleanup = () => {
        dc.removeEventListener('bufferedamountlow', onLow);
        dc.removeEventListener('close', onClose);
      };
      dc.addEventListener('bufferedamountlow', onLow);
      dc.addEventListener('close', onClose);
    });
  }

  private async processSendQueue() {
    if (this.isSending || !this.dc || this.dc.readyState !== 'open') return;
    this.isSending = true;

    try {
      while (this.sendQueue.length > 0) {
        const item = this.sendQueue.shift();
        if (!item || !item.file) continue;
        await this.sendSingleFile(item);
      }
      if (this.dc && this.dc.readyState === 'open') {
        this.dc.send(JSON.stringify({ type: 'all-done' }));
      }
      this.events.onAllTransfersComplete();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'File transfer failed.';
      this.events.onStatusChange('error', msg);
    } finally {
      this.isSending = false;
    }
  }

  private async sendSingleFile(item: TransferFileItem): Promise<void> {
    const dc = this.dc;
    const file = item.file;
    if (!dc || dc.readyState !== 'open' || !file) return;

    dc.send(
      JSON.stringify({
        type: 'file-start',
        id: item.id,
        name: item.name,
        size: item.size,
        mimeType: item.mimeType || 'application/octet-stream',
      })
    );

    const startTime = performance.now();
    let offset = 0;
    let lastUiUpdate = 0;
    const READ_BLOCK_SIZE = 1024 * 1024; // 1 MB read block, sent in 64 KB SCTP chunks

    this.events.onFileProgress({
      ...item,
      status: 'transferring',
      progress: 0,
      transferredBytes: 0,
    });

    while (offset < file.size) {
      if (dc.readyState !== 'open') {
        throw new Error('Connection closed during transfer.');
      }

      const blockEnd = Math.min(offset + READ_BLOCK_SIZE, file.size);
      const blockBuffer = new Uint8Array(await file.slice(offset, blockEnd).arrayBuffer());

      for (let pos = 0; pos < blockBuffer.byteLength; pos += CHUNK_SIZE) {
        if (dc.readyState !== 'open') {
          throw new Error('Connection closed during transfer.');
        }
        if (dc.bufferedAmount > MAX_BUFFERED_AMOUNT) {
          await this.waitForBufferLow(dc);
        }
        const end = Math.min(pos + CHUNK_SIZE, blockBuffer.byteLength);
        dc.send(blockBuffer.subarray(pos, end));
        offset += end - pos;

        const now = performance.now();
        if (now - lastUiUpdate >= 80 || offset >= file.size) {
          lastUiUpdate = now;
          const elapsedSec = Math.max((now - startTime) / 1000, 0.01);
          const progress = file.size > 0 ? Math.min(100, (offset / file.size) * 100) : 100;
          this.events.onFileProgress({
            ...item,
            status: offset >= file.size ? 'completed' : 'transferring',
            transferredBytes: offset,
            progress,
            speedBps: offset / elapsedSec,
          });
        }
      }
    }

    dc.send(JSON.stringify({ type: 'file-end', id: item.id }));

    const elapsedSec = Math.max((performance.now() - startTime) / 1000, 0.01);
    this.events.onFileProgress({
      ...item,
      status: 'completed',
      transferredBytes: file.size,
      progress: 100,
      speedBps: file.size / elapsedSec,
    });
  }

  public disconnect() {
    this.destroyed = true;
    this.sendQueue = [];
    if (this.dc) {
      try {
        this.dc.close();
      } catch {
        // ignore
      }
      this.dc = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN && this.roomCode) {
          this.ws.send(JSON.stringify({ type: 'leave-room', code: this.roomCode }));
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
