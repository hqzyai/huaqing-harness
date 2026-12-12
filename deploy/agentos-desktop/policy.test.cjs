'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { allowsNavigation, parseDeployment } = require('./policy.cjs')

const entryUrl = 'https://agentos.example/app/client'

test('preserves the employee deployment path and trusts its origin by default', () => {
  assert.deepEqual(parseDeployment({ entryUrl }), {
    entryUrl,
    origins: new Set(['https://agentos.example']),
  })
})

test('permits login, OIDC callbacks, the dashboard and configured identity origins', () => {
  const deployment = parseDeployment({
    entryUrl,
    trustedOrigins: ['https://LOGIN.example:443/', 'https://mfa.example:8443'],
  })
  for (const target of [
    'https://agentos.example/app/client/login',
    'https://agentos.example/api/agent-instances/abc/web/',
    'https://agentos.example/app/client?code=once',
    'https://login.example/authorize?scope=openid#confirm',
    'https://mfa.example:8443/verify',
  ]) assert.equal(allowsNavigation(target, deployment), true, target)
  assert.equal(allowsNavigation('https://mfa.example/verify', deployment), false)
})

test('rejects malformed launch settings and entry URLs carrying credentials or callbacks', () => {
  for (const settings of [null, [], 'settings', {}, { entryUrl, trustedOrigins: null }, { entryUrl, trustedOrigins: entryUrl }]) {
    assert.throws(() => parseDeployment(settings))
  }
  for (const value of ['/app/client', 'https:/agentos.example', 'http://agentos.example',
    'https://user:password@agentos.example/app/client', 'https://@agentos.example', 'https://*.example',
    entryUrl + '?', entryUrl + '#', entryUrl + '?code=once', entryUrl + '#account']) {
    assert.throws(() => parseDeployment({ entryUrl: value }), /entryUrl/u)
  }
})

test('requires complete origins in the trusted origin list', () => {
  for (const value of [null, 1, {}, '*', 'https://*.example', 'https://login.example/path/..',
    'https://login.example?', 'https://login.example/#', 'https://user@login.example', 'http://login.example']) {
    assert.throws(() => parseDeployment({ entryUrl, trustedOrigins: [value] }), /trustedOrigins\[0\]/u)
  }
})

test('denies lookalike hosts, origin-changing ports, embedded credentials and other protocols', () => {
  const deployment = parseDeployment({ entryUrl })
  for (const target of ['https://agentos.example.invalid', 'https://team.agentos.example',
    'https://agentos.example:8443', 'https://outsider.example@agentos.example/',
    'https://agentos.example@outsider.example/', 'https:\\agentos.example', 'http://agentos.example/',
    '//agentos.example/', 'file:///tmp/client', 'about:blank', 'javascript:void(0)',
    'blob:https://agentos.example/id', 'data:text/plain,hello', 'https://[']) {
    assert.equal(allowsNavigation(target, deployment), false, target)
  }
})

test('accepts exact loopback HTTP origins with optional ports for local deployments', () => {
  for (const host of ['127.0.0.1', '[::1]', 'localhost']) {
    const url = 'http://' + host + ':3456/client'
    const deployment = parseDeployment({ entryUrl: url, trustedOrigins: ['http://localhost:8090'] })
    assert.equal(deployment.entryUrl, url)
    assert.equal(allowsNavigation(url + '/login', deployment), true)
    assert.equal(allowsNavigation('http://localhost:8090/session', deployment), true)
    assert.equal(allowsNavigation('http://' + host + ':3457/client', deployment), false)
  }
})

test('rejects cleartext non-loopback hosts and alternate IP spellings', () => {
  for (const host of ['api.example', 'localhost.example', '127.0.0.2', '127.1', '2130706433',
    '0x7f000001', '127.000.000.001', '[0:0:0:0:0:0:0:1]', 'localhost.', 'test.localhost']) {
    const url = 'http://' + host
    assert.throws(() => parseDeployment({ entryUrl: url }))
    assert.throws(() => parseDeployment({ entryUrl, trustedOrigins: [url] }))
  }
})
