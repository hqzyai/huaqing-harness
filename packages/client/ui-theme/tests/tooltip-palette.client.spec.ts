/** Brand palettes keep tooltip text and shortcut keys readable on the same surface. */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { parseRules } from './stylesheet-scan.ts'

const brand = parseRules(readFileSync(new URL('../src/styles/huaqing-brand.css', import.meta.url), 'utf8'))

it.each([
  ['body', '#e8e8e8', '#262626', '#d4d4d4'],
  ['body[data-ds-dark-theme]', '#404040', '#fafafa', '#525252'],
])('pairs the gray tooltip surface with its label and shortcut colors on %s', (selector, background, label, key) => {
  const tokens = new Map(brand.flatMap(rule => rule.selectors.includes(selector) ? rule.declarations : []))
  expect(tokens.get('--dsw-alias-tooltip-bg')).toBe(background)
  expect(tokens.get('--dsw-alias-tooltip-label')).toBe(label)
  expect(tokens.get('--dsw-alias-tooltip-key-bg')).toBe(key)
})
