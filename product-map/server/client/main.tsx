import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { room as productRoom } from '../../lib/product-map.mjs'

if (import.meta.env.VITE_PRODUCT_MAP) {
 const url = new URL(window.location.href)
 if (!url.searchParams.has('room')) {
  url.searchParams.set('room', productRoom)
  window.history.replaceState(window.history.state, '', url)
 }
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
	<React.StrictMode>
		<App />
	</React.StrictMode>
)
