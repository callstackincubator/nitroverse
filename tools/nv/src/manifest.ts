import { z } from 'zod'

export const platformSchema = z.enum(['ios', 'android'])
export const statusSchema = z.enum(['planned', 'experimental', 'beta', 'stable', 'deprecated'])
export const kindSchema = z.enum(['api', 'view'])

export type Platform = z.infer<typeof platformSchema>
export type Status = z.infer<typeof statusSchema>
export type Kind = z.infer<typeof kindSchema>

/** e.g. `android.permission.CAMERA` */
const androidPermissionSchema = z
  .string()
  .regex(
    /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)+$/,
    'expected a dotted permission name such as android.permission.CAMERA',
  )

/**
 * Native configuration a module needs from the host app.
 *
 * - `ios.infoPlist`: Info.plist keys to add; values are plain plist values expressed as JSON
 *   (string, number, boolean, array or object), e.g. `{ "NSCameraUsageDescription": "..." }`.
 * - `ios.entitlements`: entitlement keys to add, same value shape as `infoPlist`.
 * - `ios.backgroundModes`: `UIBackgroundModes` entries, e.g. `["audio"]`.
 * - `android.permissions`: `<uses-permission>` names, e.g. `android.permission.CAMERA`.
 * - `android.manifestFragments`: raw XML snippets inserted into `<application>` or `<manifest>`.
 */
export const nativeConfigSchema = z
  .object({
    ios: z
      .object({
        infoPlist: z.record(z.string(), z.json()).optional(),
        entitlements: z.record(z.string(), z.json()).optional(),
        backgroundModes: z.array(z.string().min(1)).optional(),
      })
      .strict()
      .optional(),
    android: z
      .object({
        permissions: z.array(androidPermissionSchema).optional(),
        manifestFragments: z
          .object({
            application: z.array(z.string()).optional(),
            manifest: z.array(z.string()).optional(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

/** Schema of the `"nitroverse"` key in a module's package.json. */
export const manifestSchema = z
  .object({
    platforms: z
      .array(platformSchema)
      .min(1)
      .refine((p) => new Set(p).size === p.length, 'platforms must be unique'),
    status: statusSchema,
    kind: kindSchema,
    expoEquivalent: z.string().min(1).nullable(),
    nativeConfig: nativeConfigSchema.optional(),
  })
  .strict()

export type Manifest = z.infer<typeof manifestSchema>

export function manifestJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(manifestSchema, { io: 'input' }) as Record<string, unknown>
}
