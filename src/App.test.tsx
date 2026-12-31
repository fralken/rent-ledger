// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { App } from './App'

it('shows the app name', async () => {
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'Affitti' })).toBeTruthy()
})
