import { describe, expect, test } from 'bun:test'
import { manifestJsonSchema, manifestSchema } from '../src/manifest'

const valid = {
  platforms: ['ios', 'android'],
  status: 'experimental',
  kind: 'api',
  expoEquivalent: null,
  nativeConfig: {},
}

describe('manifestSchema', () => {
  test('accepts the template default', () => {
    expect(manifestSchema.safeParse(valid).success).toBe(true)
  })

  test('accepts a full native config', () => {
    const result = manifestSchema.safeParse({
      ...valid,
      expoEquivalent: 'expo-camera',
      nativeConfig: {
        ios: {
          infoPlist: { NSCameraUsageDescription: 'Camera', Nested: { a: [1, true] } },
          entitlements: { 'aps-environment': 'development' },
          backgroundModes: ['audio'],
        },
        android: {
          permissions: ['android.permission.CAMERA'],
          manifestFragments: { application: ['<service android:name=".S" />'], manifest: [] },
        },
      },
    })
    expect(result.success).toBe(true)
  })

  test('rejects the web platform', () => {
    expect(manifestSchema.safeParse({ ...valid, platforms: ['web'] }).success).toBe(false)
  })

  test('rejects empty and duplicate platforms', () => {
    expect(manifestSchema.safeParse({ ...valid, platforms: [] }).success).toBe(false)
    expect(manifestSchema.safeParse({ ...valid, platforms: ['ios', 'ios'] }).success).toBe(false)
  })

  test('rejects unknown keys at every level', () => {
    expect(manifestSchema.safeParse({ ...valid, extra: 1 }).success).toBe(false)
    expect(manifestSchema.safeParse({ ...valid, nativeConfig: { web: {} } }).success).toBe(false)
    expect(
      manifestSchema.safeParse({ ...valid, nativeConfig: { ios: { plist: {} } } }).success,
    ).toBe(false)
    expect(
      manifestSchema.safeParse({
        ...valid,
        nativeConfig: { android: { manifestFragments: { activity: [] } } },
      }).success,
    ).toBe(false)
  })

  test('rejects bad status, kind and permission names', () => {
    expect(manifestSchema.safeParse({ ...valid, status: 'alpha' }).success).toBe(false)
    expect(manifestSchema.safeParse({ ...valid, kind: 'component' }).success).toBe(false)
    expect(
      manifestSchema.safeParse({
        ...valid,
        nativeConfig: { android: { permissions: ['CAMERA'] } },
      }).success,
    ).toBe(false)
  })

  test('requires expoEquivalent to be present', () => {
    const { expoEquivalent: _omitted, ...rest } = valid
    expect(manifestSchema.safeParse(rest).success).toBe(false)
  })

  test('exports a JSON Schema', () => {
    const schema = manifestJsonSchema() as { additionalProperties?: boolean }
    expect(schema.additionalProperties).toBe(false)
  })
})
