import { useEffect, useRef, useState } from 'react'
import { serializeTldrawJson, useEditor } from 'tldraw'
import { journeyFetch, journeyApi } from './api'
import { MapButton, MapInput, MapPopover, useMapT } from './ProductMapUI'
import './canvas-save.css'

// A viewer front-end answers with the SPA fallback HTML here, so the content type decides.
async function call<T>(roomId: string, path: string, method: 'GET' | 'POST' | 'DELETE', body?: unknown): Promise<T | null> {
	try {
		const res = await journeyFetch(journeyApi(path + (path.includes('?') ? '&' : '?') + 'room=' + encodeURIComponent(roomId)), {
			method,
			headers: body ? { 'Content-Type': 'application/json' } : undefined,
			body: body ? JSON.stringify(body) : undefined,
		})
		if (!res.headers.get('content-type')?.includes('application/json')) return null
		const parsed = (await res.json()) as T & { error?: string }
		if (!res.ok) throw new Error(parsed.error ?? `${res.status}`)
		return parsed
	} catch (e) {
		if (e instanceof Error && e.message && !e.message.includes('Failed to fetch')) throw e
		return null
	}
}

export function SaveButton({ roomId, productMap }: { roomId: string; productMap?: boolean }) {
	const editor = useEditor()
	const mt = useMapT()
	const [busy, setBusy] = useState(false)
	const [note, setNote] = useState<string | null>(null)
	const [name, setName] = useState<string | null>(null)
	const [exists, setExists] = useState(false)
	const [canSave, setCanSave] = useState(false)
	const trigger = useRef<HTMLButtonElement>(null)
	const closeForm = () => {
		setName(null)
		requestAnimationFrame(() => trigger.current?.focus())
	}

	useEffect(() => {
		call<{ dir: string }>(roomId, '/save', 'GET').then((r) => setCanSave(r !== null)).catch(() => setCanSave(false))
	}, [roomId])

	useEffect(() => {
		if (name === null) return
		call<{ exists: boolean }>(roomId, `/save?name=${encodeURIComponent(name)}`, 'GET')
			.then((r) => setExists(r?.exists ?? false))
			.catch(() => setExists(false))
	}, [name, roomId])

	if (!canSave) return null

	const guard = async (work: () => Promise<void>) => {
		setBusy(true)
		setNote(null)
		try {
			await work()
		} catch (e) {
			setNote((e as Error).message)
		} finally {
			setBusy(false)
		}
	}

	const download = () =>
		guard(async () => {
			const file = await serializeTldrawJson(editor)
			const href = URL.createObjectURL(new Blob([file], { type: 'application/vnd.tldraw+json' }))
			const link = document.createElement('a')
			link.href = href
			link.download = `${roomId}.tldr`
			link.click()
			URL.revokeObjectURL(href)
			setNote(productMap ? mt('save.downloaded') : 'downloaded')
		})

	const save = () =>
		guard(async () => {
			const file = await serializeTldrawJson(editor)
			const saved = await call<{ path: string; records: number }>(roomId, '/save', 'POST', { name: name ?? roomId, file })
			if (saved) setNote(`${saved.records} records → ${saved.path.split('/').slice(-2).join('/')}`)
			closeForm()
		})

	if (productMap) {
		return (
			<div className="journey-save map-save-group">
				<MapButton ref={trigger} icon="export" disabled={busy} aria-expanded={name !== null} onClick={() => setName(`${roomId}.tldr`)}>
					{mt('save.exportRoom')}
				</MapButton>
				<MapButton icon="download" disabled={busy} onClick={download}>
					{mt('save.downloadRoom')}
				</MapButton>
				{(name !== null || note) && <MapPopover className="journey-save-panel" onClose={name !== null ? closeForm : () => { setNote(null); trigger.current?.focus() }}>
					{note && <div className="journey-save-note" role="status">{note}</div>}
					{name !== null ? <div className="journey-save-form">
						<label htmlFor="journey-save-name">{mt('save.filename')}</label>
						<MapInput
							id="journey-save-name"
							value={name}
							autoFocus
							onChange={(e) => setName(e.target.value)}
							onKeyDown={(e) => {
								e.stopPropagation()
								if (e.key === 'Enter') save()
								if (e.key === 'Escape') closeForm()
							}}
						/>
						<div className="journey-save-actions">
							<MapButton icon="close" disabled={busy} onClick={closeForm}>{mt('save.cancel')}</MapButton>
							<MapButton variant="primary" icon="check" disabled={busy} onClick={save}>{exists ? mt('save.overwrite') : mt('save.write')}</MapButton>
						</div>
					</div> : <MapButton icon="close" onClick={() => { setNote(null); trigger.current?.focus() }}>{mt('save.dismiss')}</MapButton>}
				</MapPopover>}
			</div>
		)
	}

	return (
		<div className="journey-save">
			<button ref={trigger} type="button" className="tlui-button" disabled={busy} aria-expanded={name !== null} onClick={() => setName(`${roomId}.tldr`)}>
				save
			</button>
			<button type="button" className="tlui-button" disabled={busy} onClick={download}>
				download
			</button>
			{(name !== null || note) && <div className="journey-save-panel">
				{note && <div className="journey-save-note" role="status">{note}</div>}
				{name !== null ? <div className="journey-save-form">
					<label htmlFor="journey-save-name">Filename</label>
					<input
						id="journey-save-name"
						value={name}
						autoFocus
						onChange={(e) => setName(e.target.value)}
						onKeyDown={(e) => {
							e.stopPropagation()
							if (e.key === 'Enter') save()
							if (e.key === 'Escape') closeForm()
						}}
					/>
					<div className="journey-save-actions">
						<button type="button" className="tlui-button" disabled={busy} onClick={closeForm}>Cancel</button>
						<button type="button" className="tlui-button" disabled={busy} onClick={save}>{exists ? 'overwrite' : 'write'}</button>
					</div>
				</div> : <button type="button" className="tlui-button" onClick={() => { setNote(null); trigger.current?.focus() }}>Dismiss</button>}
			</div>}
		</div>
	)
}
