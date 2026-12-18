import { act, render, screen } from '@testing-library/react'
import App from './App'
import { fakeDeps, fakeView } from './test/fakeRoom'

test('shows the game name and the connection state from the live room', () => {
  const { room, connect } = fakeDeps()
  render(<App connect={connect} />)
  expect(screen.getByRole('heading', { name: 'Pickpocket' })).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Connecting')

  const person = { id: 'p1', nickname: 'Fox', status: 'seated' as const, isHost: true, away: false }
  act(() => room.push(fakeView({ room: { ...fakeView().room, people: [person] } }), 'SUBSCRIBED'))
  expect(screen.getByRole('status')).toHaveTextContent('Connected')
  expect(screen.getByText(/1 person in the room/)).toBeInTheDocument()
})
