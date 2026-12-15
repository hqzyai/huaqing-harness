/** Deployment settings and navigation permissions for the AgentOS desktop client. */
'use strict'

const { BlockList } = require('node:net')

const privateNetworks = new BlockList()
privateNetworks.addSubnet('10.0.0.0', 8)
privateNetworks.addSubnet('172.16.0.0', 12)
privateNetworks.addSubnet('192.168.0.0', 16)
privateNetworks.addSubnet('fc00::', 7, 'ipv6')

function allowsHttp(authority, hostname) {
  // URL parsing normalizes shortened, octal and integer IPv4 forms.
  const literal = authority.replace(/:[0-9]+$/u, '').toLowerCase()
  if (hostname.startsWith('[') && hostname !== '[::1]') return privateNetworks.check(hostname.slice(1, -1), 'ipv6')
  if (literal !== hostname) return false
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') return true
  return privateNetworks.check(hostname)
}

function webUrl(value) {
  if (typeof value !== 'string' || /[\s\\]/u.test(value)) return null
  const authority = /^(https?):\/\/([^/?#]+)/iu.exec(value)
  if (!authority || authority[2].includes('@')) return null
  const url = URL.parse(value)
  if (!url || url.hostname.includes('*')) return null
  if (url.protocol === 'http:' && !allowsHttp(authority[2], url.hostname)) return null
  return url
}

/**
 * Validate administrator-supplied settings before opening the employee workspace.
 * @param {unknown} settings Parsed deployment JSON.
 * @returns {{entryUrl: string, origins: Set<string>}} Entry URL and exact trusted navigation origins.
 */
function parseDeployment(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new Error('Deployment settings must be a JSON object.')
  }
  const entry = webUrl(settings.entryUrl)
  if (!entry || /[?#]/u.test(settings.entryUrl)) {
    throw new Error('entryUrl must be an HTTPS URL (or a private IP or loopback HTTP URL) without credentials, a query or a fragment.')
  }
  const trustedOrigins = settings.trustedOrigins === undefined ? [] : settings.trustedOrigins
  if (!Array.isArray(trustedOrigins)) throw new Error('trustedOrigins must be a list of origins.')

  const origins = new Set([entry.origin])
  for (const [index, value] of trustedOrigins.entries()) {
    const url = webUrl(value)
    if (!url || !/^https?:\/\/[^/?#]+\/?$/iu.test(value)) {
      throw new Error(`trustedOrigins[${index}] must contain one HTTPS origin or an HTTP origin on a private IP or loopback host.`)
    }
    origins.add(url.origin)
  }
  return { entryUrl: entry.href, origins }
}

/**
 * Check a navigation target, including employee login and identity-provider callbacks.
 * @param {string} target Absolute navigation URL supplied by Chromium.
 * @param {{origins: Set<string>}} deployment Validated deployment settings.
 * @returns {boolean} Whether Chromium may navigate to this target.
 */
function allowsNavigation(target, deployment) {
  const url = webUrl(target)
  return url !== null && deployment.origins.has(url.origin)
}

module.exports = { parseDeployment, allowsNavigation }
