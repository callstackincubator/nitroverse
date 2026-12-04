import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectFiles, computeFingerprint } from '../native-fingerprint.ts'

const root = mkdtempSync(join(tmpdir(), 'fp-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function write(rel: string, content: string) {
  mkdirSync(join(root, rel, '..'), { recursive: true })
  writeFileSync(join(root, rel), content)
}

write('bun.lock', 'lock')
write('package.json', '{}')
write('apps/host/app.json', '{}')
write('apps/host/ios/App.swift', 'a')
write('apps/host/ios/build/out.o', 'junk')
write('apps/host/android/app/build.gradle', 'g')
write('apps/host/android/.gradle/cache', 'junk')
write('packages/m/Package.swift', 'p')
write('packages/m/nitro.json', '{}')
write('packages/m/ios/M.swift', 's')
write('packages/m/android/M.kt', 'k')
write('packages/m/cpp/m.cpp', 'c')
write('packages/m/nitrogen/generated/apple/a.swift', 'x')
write('packages/m/nitrogen/generated/android/a.kt', 'y')
write('packages/m/nitrogen/generated/shared/a.hpp', 'z')
write('packages/m/node_modules/dep/index.js', 'junk')

describe('native fingerprint', () => {
  test('is deterministic and excludes build output', () => {
    expect(computeFingerprint(root)).toBe(computeFingerprint(root))
    const files = collectFiles(root)
    expect(
      files.some(
        (f) => f.includes('/build/') || f.includes('/.gradle/') || f.includes('node_modules'),
      ),
    ).toBe(false)
  })

  test('platform filters keep only relevant files', () => {
    const ios = collectFiles(root, 'ios')
    const android = collectFiles(root, 'android')
    expect(ios).toContain('packages/m/Package.swift')
    expect(ios).toContain('packages/m/nitrogen/generated/apple/a.swift')
    expect(ios).not.toContain('packages/m/android/M.kt')
    expect(ios).not.toContain('packages/m/nitrogen/generated/android/a.kt')
    expect(android).toContain('apps/host/android/app/build.gradle')
    expect(android).not.toContain('apps/host/ios/App.swift')
    expect(android).toContain('packages/m/cpp/m.cpp')
    expect(android).toContain('packages/m/nitrogen/generated/shared/a.hpp')
  })

  test('changes when a relevant file changes, not when an irrelevant one does', () => {
    const iosBefore = computeFingerprint(root, 'ios')
    const androidBefore = computeFingerprint(root, 'android')
    write('packages/m/android/M.kt', 'k2')
    expect(computeFingerprint(root, 'ios')).toBe(iosBefore)
    expect(computeFingerprint(root, 'android')).not.toBe(androidBefore)
    write('apps/host/ios/build/out.o', 'other junk')
    expect(computeFingerprint(root, 'ios')).toBe(iosBefore)
    write('bun.lock', 'lock2')
    expect(computeFingerprint(root, 'ios')).not.toBe(iosBefore)
  })
})
