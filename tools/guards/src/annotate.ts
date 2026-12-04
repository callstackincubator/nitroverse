export type Severity = 'error' | 'warning' | 'notice'

export type Finding = {
  rule: string
  file?: string
  line?: number
  message: string
  severity?: Severity
}

function escapeData(value: string): string {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
}

function escapeProperty(value: string): string {
  return escapeData(value).replace(/:/g, '%3A').replace(/,/g, '%2C')
}

/** Formats a finding as a GitHub Actions workflow command (`::error file=..::msg`). */
export function formatAnnotation(finding: Finding): string {
  const severity = finding.severity ?? 'error'
  const props: string[] = []
  if (finding.file) props.push(`file=${escapeProperty(finding.file)}`)
  if (finding.line !== undefined) props.push(`line=${finding.line}`)
  props.push(`title=${escapeProperty(finding.rule)}`)
  return `::${severity} ${props.join(',')}::${escapeData(finding.message)}`
}
