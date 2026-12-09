export type DeviceType = 'mobile' | 'desktop';
export type TransferRole = 'sender' | 'receiver';

export type AppScreen =
  | 'home'
  | 'send-select'
  | 'connect-wait'
  | 'connect-join'
  | 'transfer';

export type ConnectionStatus =
  | 'idle'
  | 'connecting-signal'
  | 'waiting-peer'
  | 'connecting-p2p'
  | 'connected'
  | 'disconnected'
  | 'error';

export type FileStatus = 'queued' | 'transferring' | 'completed' | 'failed';

export interface TransferFileItem {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  progress: number; // 0..100
  transferredBytes: number;
  speedBps: number;
  status: FileStatus;
  file?: File; // Present on sender
  blobUrl?: string; // Present on receiver when completed
}

export interface PeerMeta {
  deviceType: DeviceType;
  deviceName: string;
  role: TransferRole;
}
