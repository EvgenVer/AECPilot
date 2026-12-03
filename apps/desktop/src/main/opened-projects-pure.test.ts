import { describe, expect, it } from 'vitest'
import { OpenedProjects } from './opened-projects-pure'

describe('OpenedProjects', () => {
  it('writes into the current project when the tab names none', () => {
    const opened = new OpenedProjects()
    expect(opened.target(undefined, 'D:\\B')).toBe('D:\\B')
  })

  it('writes into the project the tab came from when it was opened in this run', () => {
    const opened = new OpenedProjects()
    opened.remember('D:\\Projects\\A')
    opened.remember('D:\\Projects\\B')
    expect(opened.target('d:\\projects\\a', 'D:\\Projects\\B')).toBe('D:\\Projects\\A')
  })

  it('refuses a folder this run never opened', () => {
    const opened = new OpenedProjects()
    opened.remember('D:\\Projects\\B')
    expect(opened.target('C:\\Windows', 'D:\\Projects\\B')).toBeUndefined()
    expect(opened.target('', 'D:\\Projects\\B')).toBeUndefined()
    expect(opened.target(42, 'D:\\Projects\\B')).toBeUndefined()
  })
})
