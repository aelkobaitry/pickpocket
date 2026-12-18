import { render, screen } from '@testing-library/react'
import App from './App'

test('shows the game name', () => {
  render(<App />)
  expect(screen.getByRole('heading', { name: 'Pickpocket' })).toBeInTheDocument()
})
