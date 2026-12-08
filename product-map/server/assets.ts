// Adapted from tldraw's `templates/simple-server-example` (MIT).
import { randomUUID } from 'node:crypto'
import { link, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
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

export async function storeAssetIfAbsent(id: string, bytes: Uint8Array, contentType?: string): Promise<boolean> {
	await mkdir(DIR, { recursive: true })
	const path = join(DIR, sanitizeAssetId(id))
	const temporary = `${path}.${randomUUID()}.next`
	await writeFile(temporary, bytes)
	await writeFile(`${temporary}.type`, contentType || 'application/octet-stream')
	try {
		await link(temporary, path)
	} catch (error) {
		await Promise.all([unlink(temporary), unlink(`${temporary}.type`)].map((p) => p.catch(() => {})))
		if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
		throw error
	}
	await unlink(temporary)
	await rename(`${temporary}.type`, `${path}.type`)
	return true
}

export async function loadAsset(id: string): Promise<{ data: Buffer; contentType: string }> {
	const path = join(DIR, sanitizeAssetId(id))
	const data = await readFile(path)
	const contentType = await readFile(`${path}.type`, 'utf8').catch(() => 'application/octet-stream')
	return { data, contentType }
}
