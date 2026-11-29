export interface User {
  id: string
  name: string
  email?: string
  active: boolean
}
export interface Board {
  id: string
  name: string
  width: number
  height: number
  thumbnail?: string
}
export interface BoardSnapshot {
  documentId: string
  documentName: string
  pageId: string
  boards: Board[]
  selectedIds: string[]
}
export interface Project {
  id: string
  name: string
  archived: boolean
}
export interface Design {
  id: string
  projectId: string
  name: string
  currentVersionId?: string
}
export interface Member {
  projectId: string
  userId: string
  role: 'owner' | 'editor' | 'viewer'
}
export interface Snapshot {
  projects: Project[]
  designs: Design[]
  members: Member[]
}
export interface ParseTask {
  id: string
  projectId: string
  designId: string
  versionId: string
  status: 'queued' | 'processing' | 'succeeded' | 'failed'
  stage: string
  progress: number
  error?: string
}
export type UploadStage =
  | 'idle'
  | 'preparing'
  | 'uploading'
  | 'merging'
  | 'parsing'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
export interface UploadState {
  stage: UploadStage
  progress: number
  message: string
  task?: ParseTask
  error?: string
  connectionLost?: boolean
  resultUrl?: string
}
export interface AppState {
  serviceUrl?: string
  restoringSession?: boolean
  sessionNotice?: string
  user: User | null
  snapshot: Snapshot
  document: BoardSnapshot | null
  upload: UploadState
}
export interface UploadInput {
  documentId: string
  pageId: string
  boardIds: string[]
  projectId: string
  designId?: string
  name: string
  note: string
}
export interface UploadSession {
  uploadId: string
  chunkSize: number
  chunkCount: number
}
