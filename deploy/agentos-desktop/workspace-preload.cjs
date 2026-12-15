/** Report the first visible content from the isolated renderer, including SPA startup. */
'use strict'

const { ipcRenderer } = require('electron')

if (process.isMainFrame) {
  const observer = new PerformanceObserver(list => {
    if (!list.getEntriesByName('first-contentful-paint').length) return
    observer.disconnect()
    ipcRenderer.send('agentos:painted')
  })
  observer.observe({ type: 'paint', buffered: true })
  window.addEventListener('pageshow', event => {
    if (event.persisted) ipcRenderer.send('agentos:painted')
  })
}
