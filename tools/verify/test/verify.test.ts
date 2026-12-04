import { describe, expect, it } from 'bun:test'
import { parseArgs, renderSummary, STEPS, tail, type Report } from '../verify.ts'

describe('verify helpers', () => {
  it('parses flags', () => {
    expect(parseArgs(['--only', 'lint,format', '--json'])).toEqual({
      only: ['lint', 'format'],
      json: true,
    })
    expect(parseArgs([])).toEqual({ only: null, json: false })
    expect(() => parseArgs(['--nope'])).toThrow()
  })
  it('tails output', () => {
    const text = Array.from({ length: 100 }, (_, i) => `l${i}`).join('\n')
    expect(tail(text).split('\n')).toHaveLength(40)
    expect(tail(text).endsWith('l99')).toBe(true)
  })
  it('marks nv-test as skipped for M2', () => {
    expect(STEPS.find((s) => s.name === 'nv-test')?.skip).toBe('M2')
  })
  it('renders a summary table', () => {
    const report: Report = {
      schemaVersion: 1,
      ok: false,
      startedAt: 'a',
      finishedAt: 'b',
      durationMs: 1000,
      git: { head: 'abcdef012345', branch: 'x', dirty: false },
      steps: [
        {
          name: 'lint',
          command: 'c',
          status: 'fail',
          exitCode: 1,
          durationMs: 500,
          outputTail: '',
        },
        {
          name: 'nv-test',
          command: 'c',
          status: 'skipped',
          exitCode: null,
          durationMs: 0,
          outputTail: '',
          reason: 'M2',
        },
      ],
    }
    const md = renderSummary(report)
    expect(md).toContain('verify: FAIL')
    expect(md).toContain('| lint | FAIL | 0.5s |')
    expect(md).toContain('| nv-test | skipped (M2) | 0.0s |')
  })
})
