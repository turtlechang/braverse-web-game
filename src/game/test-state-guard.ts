export const isLocalhostHostname = (hostname: string): boolean =>
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'

export const hasLocalTestStateParam = (
  searchString: string,
  hostname: string,
): boolean => {
  if (!isLocalhostHostname(hostname)) return false
  return Boolean(new URLSearchParams(searchString).get('test-state'))
}
