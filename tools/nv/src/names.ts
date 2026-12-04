export const NAME_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

// Namespaces that clash with C++, Swift or Kotlin keywords and macros.
const RESERVED = new Set(
  (
    'alignas alignof and as asm associatedtype auto bitand bitor bool break case catch char class compl ' +
    'concept const consteval constexpr constinit continue decltype default defer deinit delete do double ' +
    'else enum explicit export extension extern fallthrough false fileprivate float for friend fun func goto ' +
    'guard if import in init inline inout int interface internal is let linux long mutable namespace new nil ' +
    'noexcept not null nullptr object operator or package precedencegroup private protected protocol public ' +
    'register repeat requires rethrows return self short signed sizeof static struct subscript super switch ' +
    'template this throw throws true try typealias typedef typeid typename typeof union unix unsigned using ' +
    'val var virtual void volatile when where while xor ' +
    // Identifiers that collide with C++ namespaces, the Nitro / NitroUI stack or platform frameworks.
    'sdk cli host nv std margelo nitro nitroverse facebook jni swift react hermes android ios objc foundation kotlin java'
  ).split(' '),
)

export type Names = {
  /** kebab-case directory name, e.g. `secure-store` */
  name: string
  /** `SecureStore` */
  pascal: string
  /** lowercase without dashes, e.g. `securestore` (C++ / Kotlin namespace segment) */
  flat: string
  /** Apple module name and Android C++ library name, e.g. `NitroverseSecureStore` */
  moduleId: string
  /** `@nitroverse/secure-store` */
  packageName: string
}

/**
 * Key under which module names collide: the flat, lowercased namespace segment. `zz-review`,
 * `zzreview` and `zz-re-view` all map to `zzreview` (same C++ / Kotlin namespace, and module ids
 * that differ only in case on case-insensitive file systems).
 */
export function namespaceKey(name: string): string {
  return name.replaceAll('-', '').toLowerCase()
}

/**
 * The PascalCase stem of a view module's classes. A view module appends `View` itself, so a
 * trailing `View` of the name is dropped (`map-view` gives `Map` and `MapView`, not `MapViewView`).
 * A name that is only `view` keeps its stem.
 */
export function viewStem(pascal: string): string {
  const stem = pascal.replace(/View$/, '')
  return stem === '' ? pascal : stem
}

/** Components exported by the renderer; a module view component must not shadow them. */
export const RENDERER_BUILTIN_VIEWS = [
  'View',
  'MaskedView',
  'Text',
  'ScrollView',
  'ScrollViewContent',
  'Image',
  'TextInput',
  'ListView',
]

/** Name of the React component a view module exports (`map` and `map-view` both give `MapView`). */
export function viewComponentName(name: string): string {
  const pascal = name
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
  return `${viewStem(pascal)}View`
}

/** Problem with a view module's exported component name, or `null`. */
export function validateViewName(name: string): string | null {
  const component = viewComponentName(name)
  if (RENDERER_BUILTIN_VIEWS.includes(component)) {
    return `"${name}" would export a component named ${component}, which clashes with a built-in nitro-ui-renderer view; choose another name`
  }
  return null
}

export function validateName(name: string): string | null {
  if (!NAME_PATTERN.test(name)) {
    return `invalid module name "${name}": use kebab-case matching ${NAME_PATTERN.source}`
  }
  const flat = name.replaceAll('-', '')
  if (RESERVED.has(flat)) {
    return `"${flat}" is a reserved word or macro in C++, Swift or Kotlin; choose another name`
  }
  return null
}

export function deriveNames(name: string): Names {
  const error = validateName(name)
  if (error) throw new Error(error)
  const pascal = name
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
  return {
    name,
    pascal,
    flat: name.replaceAll('-', ''),
    moduleId: `Nitroverse${pascal}`,
    packageName: `@nitroverse/${name}`,
  }
}
