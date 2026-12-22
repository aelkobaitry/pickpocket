import { ConnectionLine } from '../room/ConnectionLine.tsx'

export function FindingSeat() {
  return (
    <main className="app-shell stone join-screen">
      <header className="join-header">
        <h1>Pickpocket</h1>
        <ConnectionLine />
      </header>
      <section className="panel" aria-labelledby="finding-heading" aria-busy="true">
        <h2 id="finding-heading">Finding your seat…</h2>
      </section>
    </main>
  )
}
