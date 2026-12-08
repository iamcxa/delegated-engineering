// Adapted from tldraw's `templates/simple-server-example` (MIT).
import { randomUUID } from 'node:crypto'
import { access, link, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Readable } from 'node:stream'

const DIR = process.env.JOURNEY_ASSETS_DIR ?? './.assets'

// find-my-way decodes route params, so an encoded `../` would escape DIR without this.
export function sanitizeAssetId(id: string): string {
	return id.replace(/[^a-zA-Z0-9._-]/g, '_')
}

// `nosniff` makes a browser refuse to paint an image served as octet-stream.
export async function storeAsset(id: string, stream: Readable, contentType?: string): Promise<void> {
	await mkdir(DIR, { recursive: true })
	const path = join(DIR, sanitizeAssetId(id))
	await writeFile(path, stream)
	await writeFile(`${path}.type`, contentType || 'application/octet-stream')
}

const creating = new Map<string, Promise<unknown>>()

export async function storeAssetIfAbsent(id: string, bytes: Uint8Array, contentType?: string): Promise<boolean> {
	const path = join(DIR, sanitizeAssetId(id))
	const queue = path.toLowerCase()
	const before = creating.get(queue) ?? Promise.resolve()
	const run = before.catch(() => {}).then(async () => {
		await mkdir(DIR, { recursive: true })
		if (await access(path).then(() => true, () => false)) return false
		const staging = join(DIR, `.staging-${randomUUID()}`)
		try {
			await writeFile(staging, bytes)
			await writeFile(`${staging}.type`, contentType || 'application/octet-stream')
			await rename(`${staging}.type`, `${path}.type`)
			try { await link(staging, path) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false; throw error }
		} finally {
			await Promise.all([unlink(staging), unlink(`${staging}.type`)].map((p) => p.catch(() => {})))
		}
		return true
	})
	creating.set(queue, run)
	try { return await run } finally { if (creating.get(queue) === run) creating.delete(queue) }
}

export async function loadAsset(id: string): Promise<{ data: Buffer; contentType: string }> {
	const path = join(DIR, sanitizeAssetId(id))
	const data = await readFile(path)
	const contentType = await readFile(`${path}.type`, 'utf8').catch(() => 'application/octet-stream')
	return { data, contentType }
}
