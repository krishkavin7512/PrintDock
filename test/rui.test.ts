import { describe, expect, it } from 'vitest'
import { passwordHash, resultOf, xmlTag } from '../src/main/printer/rui-session'

describe('printer web interface helpers', () => {
  it('hashes the password the way the printer expects (SHA-256 hex)', () => {
    expect(passwordHash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('reads settings and job replies', () => {
    const xml = '<?xml version="1.0"?><root><RESULT>RD_PAGE_HARD</RESULT><PAGE_HARDINFO><SILENT_MODE>ON</SILENT_MODE><POWER_SAVE_TIME>30</POWER_SAVE_TIME></PAGE_HARDINFO></root>'
    expect(resultOf(xml)).toBe('RD_PAGE_HARD')
    expect(xmlTag(xml, 'SILENT_MODE')).toBe('ON')
    expect(xmlTag(xml, 'POWER_SAVE_TIME')).toBe('30')
    expect(xmlTag(xml, 'POWER_SAVE_ON')).toBeNull()
    expect(xmlTag('<a><getJobState>2</getJobState></a>', 'getJobState')).toBe('2')
  })
})
