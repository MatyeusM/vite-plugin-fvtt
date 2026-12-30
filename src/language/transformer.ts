import * as Logger from '@/utils/logger'

export function flattenKeys(object: object, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(object)) {
    const fullKey = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, flattenKeys(value, fullKey))
    } else {
      result[fullKey] = value
    }
  }
  return result
}

function isBranch(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function expandDotNotationKeys(
  target: Record<string, unknown>,
  source: object,
  depth = 0,
): unknown {
  if (depth > 32) Logger.fail('Max object expansion depth exceeded.')
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return source
  }

  for (const [key, value] of Object.entries(source)) {
    const parts = key.split('.')
    if (parts.includes('__proto__')) {
      Logger.warn(`Skipping unsafe key "${key}" during transformation.`)
      continue
    }
    let current = target
    const lastKey = parts.pop() as string

    for (const part of parts) {
      if (!Object.hasOwn(current, part) || !isBranch(current[part])) {
        current[part] = {}
      }
      current = current[part] as Record<string, unknown>
    }

    const existing = Object.hasOwn(current, lastKey) ? current[lastKey] : undefined
    if (isBranch(existing) && isBranch(value)) {
      expandDotNotationKeys(existing, value, depth + 1)
      continue
    }
    if (Object.hasOwn(current, lastKey)) {
      Logger.warn(`Overwriting key "${lastKey}" during transformation.`)
    }

    current[lastKey] = expandDotNotationKeys({}, value, depth + 1)
  }

  return target
}

export function transform(dataMap: Map<string, unknown>): object {
  const mergedData: Record<string, unknown> = {}
  for (const data of dataMap.values()) {
    expandDotNotationKeys(mergedData, data as object)
  }

  return mergedData
}
