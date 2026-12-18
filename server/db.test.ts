import { describe, expect, it } from 'vitest'
import { connectionUrl } from './db.js'

describe('connectionUrl', () => {
  it('drops parameters postgres.js would send as startup parameters', () => {
    const url = connectionUrl(
      'postgres://user.ref:p%40ss@pooler.example.com:6543/postgres?sslmode=require&supa=base-pooler.x',
    )
    expect(url).toBe('postgres://user.ref:p%40ss@pooler.example.com:6543/postgres?sslmode=require')
  })

  it('leaves a URL without parameters alone', () => {
    expect(connectionUrl('postgres://postgres:postgres@localhost:5432/postgres')).toBe(
      'postgres://postgres:postgres@localhost:5432/postgres',
    )
  })
})
