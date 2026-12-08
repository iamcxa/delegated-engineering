import { createTLSchema } from '@tldraw/tlschema'
import type { TLSocketRoom } from '@tldraw/sync-core'

export class HostError extends Error {
 constructor(public status: number, message: string, public details: object = {}) { super(message) }
}
export const canonicalRoom = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '_')
export const canonicalAsset = (id: string) => id.replace(/[^a-zA-Z0-9._-]/g, '_')
const schema = createTLSchema()
export function validateRecord(record: any): string | null {
 if (!record || typeof record !== 'object') return 'record is not an object'
 const { id, typeName } = record
 if (typeof id !== 'string') return 'record.id must be a string'
 if (typeof typeName !== 'string') return `record ${id} has no typeName`
 const type = (schema.types as Record<string, any>)[typeName]
 if (!type) return `record ${id} has unknown typeName "${typeName}"`
 try { type.validate(record); return null }
 catch (e) { return `record ${id} failed validation: ${(e as Error).message}` }
}
export function prepareDoc(method: string, body: any) {
 if (method === 'GET') return null
 if (method === 'PATCH') {
  const put = body?.put ?? [], remove = body?.remove ?? []
  if (!Array.isArray(put) || !Array.isArray(remove)) throw new HostError(400, 'put and remove must be arrays')
  const errors = put.map(validateRecord).filter(Boolean)
  if (errors.length) throw new HostError(400, 'validation failed', { errors })
  return { put, remove }
 }
 const snapshot = body?.snapshot ?? body
 if (!snapshot?.documents && !snapshot?.store) throw new HostError(400, 'body must be a RoomSnapshot or TLStoreSnapshot')
 return snapshot
}
export async function patchRoom(
 room: TLSocketRoom<any, any>,
 prepare: () => { put: any[]; remove: string[] },
) {
 let counts = { put: 0, removed: 0 }
 await room.updateStore(store => {
  const { put, remove } = prepare()
  for (const record of put) store.put(record)
  for (const id of remove) store.delete(id)
  counts = { put: put.length, removed: remove.length }
 })
 return { ...counts, clock: room.getCurrentDocumentClock() }
}

export async function operate(room: TLSocketRoom<any, any>, roomId: string, method: string, prepared: any) {
 if (method === 'GET') return { roomId, snapshot: room.getCurrentSnapshot() }
 if (method === 'PATCH') return { roomId, ...await patchRoom(room, () => prepared) }
 room.loadSnapshot(prepared)
 return { roomId, clock: room.getCurrentDocumentClock() }
}
