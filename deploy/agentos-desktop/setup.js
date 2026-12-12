'use strict'

const form = document.getElementById('settings')
const fields = form.querySelector('fieldset')
const entry = document.getElementById('entry-url')
const origins = document.getElementById('origins')
const advanced = document.getElementById('advanced')
const enter = document.getElementById('enter')
const retry = document.getElementById('retry')
const status = document.getElementById('status')

async function readSettings() {
  retry.hidden = true
  fields.disabled = true
  status.textContent = ''
  try {
    const settings = await window.agentosSetup.read()
    entry.value = settings.entryUrl
    origins.value = settings.trustedOrigins.join('\n')
    advanced.open = origins.value.length > 0
    fields.disabled = false
    entry.focus()
  } catch {
    status.textContent = '无法读取工作台设置，请重试'
    retry.hidden = false
    retry.focus()
  }
}

retry.addEventListener('click', readSettings)
form.addEventListener('input', () => { status.textContent = '' })
form.addEventListener('submit', async event => {
  event.preventDefault()
  if (fields.disabled) return
  const entryUrl = entry.value.trim()
  const trustedOrigins = origins.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  fields.disabled = true
  enter.textContent = '正在连接…'
  status.textContent = ''
  try {
    const result = await window.agentosSetup.save({ entryUrl, trustedOrigins })
    if (!result.ok) status.textContent = result.message || '无法保存连接设置，请检查地址后重试'
  } catch {
    status.textContent = '无法保存连接设置，请重试'
  } finally {
    fields.disabled = false
    enter.textContent = '进入工作台'
    if (status.textContent) enter.focus()
  }
})

void readSettings()
