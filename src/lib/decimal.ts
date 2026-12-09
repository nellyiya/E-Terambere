export type DecimalValue = string | number | null | undefined

type Parts = {
  coefficient: bigint
  scale: number
}

function parse(value: DecimalValue): Parts {
  const input = String(value ?? '0').trim()

  if (!/^[+-]?\d+(\.\d+)?$/.test(input)) {
    throw new Error(`Invalid decimal value: ${input}`)
  }

  const negative = input.startsWith('-')
  const unsigned = input.replace(/^[+-]/, '')
  const [whole, fraction = ''] = unsigned.split('.')
  const digits = `${whole}${fraction}`.replace(/^0+(?=\d)/, '')

  return {
    coefficient: BigInt(`${negative ? '-' : ''}${digits || '0'}`),
    scale: fraction.length,
  }
}

function format(parts: Parts): string {
  const negative = parts.coefficient < 0n
  let digits = (negative ? -parts.coefficient : parts.coefficient).toString()

  if (parts.scale > 0) {
    digits = digits.padStart(parts.scale + 1, '0')
    const split = digits.length - parts.scale
    digits = `${digits.slice(0, split)}.${digits.slice(split)}`
    digits = digits.replace(/\.?0+$/, '')
  }

  if (!digits) digits = '0'
  return `${negative && digits !== '0' ? '-' : ''}${digits}`
}

function align(a: Parts, b: Parts): [bigint, bigint, number] {
  const scale = Math.max(a.scale, b.scale)
  const left = a.coefficient * 10n ** BigInt(scale - a.scale)
  const right = b.coefficient * 10n ** BigInt(scale - b.scale)
  return [left, right, scale]
}

export function decimalAdd(a: DecimalValue, b: DecimalValue): string {
  const [left, right, scale] = align(parse(a), parse(b))
  return format({ coefficient: left + right, scale })
}

export function decimalSubtract(a: DecimalValue, b: DecimalValue): string {
  const [left, right, scale] = align(parse(a), parse(b))
  return format({ coefficient: left - right, scale })
}

export function decimalMultiply(a: DecimalValue, b: DecimalValue): string {
  const left = parse(a)
  const right = parse(b)

  return format({
    coefficient: left.coefficient * right.coefficient,
    scale: left.scale + right.scale,
  })
}

export function decimalCompare(a: DecimalValue, b: DecimalValue): number {
  const [left, right] = align(parse(a), parse(b))
  return left < right ? -1 : left > right ? 1 : 0
}

export function decimalMaxZero(value: DecimalValue): string {
  return decimalCompare(value, 0) < 0 ? '0' : format(parse(value))
}

export function formatDecimal(
  value: DecimalValue,
  maximumFractionDigits = 100,
): string {
  const normalized = format(parse(value))
  const [whole, fraction = ''] = normalized.split('.')
  const groupedWhole = BigInt(whole || '0').toLocaleString('en-US')
  const trimmedFraction = fraction.slice(0, maximumFractionDigits)

  return trimmedFraction
    ? `${groupedWhole}.${trimmedFraction}`
    : groupedWhole
}

