import { useState } from 'react'
import { ConnectScreen } from './app/ConnectScreen'
import type { AppDatabase } from './app/AppDatabase'
import { Shell } from './app/Shell'

export function App() {
  const [app, setApp] = useState<AppDatabase | null>(null)
  if (!app) return <ConnectScreen onOpen={setApp} />
  return (
    <Shell
      app={app}
      onClose={async () => {
        // Releasing the file can fail without network: the lock then expires by itself.
        await app.close().catch(console.error)
        setApp(null)
      }}
    />
  )
}
