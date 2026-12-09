/** Build the browser half using the React instance shared by Harness. */
export function clientFactory(require, name, credentialName) {
  const { createElement: h, useEffect, useState } = require('react');
  const { Button, Input } = require('@deepseek-ai/dsh-client-ui-primitives/client');
  const ocr = name === 'agentos_ocr';
  const en = {
    title: 'Recognition service', description: 'Configure the service for this tool.',
    url: 'API base URL', model: 'Model ID', key: 'API key', mode: 'OCR interface',
    chat: 'Image chat', native: 'Dedicated OCR', save: 'Save', loading: 'Loading settings…',
    saved: 'Settings saved', savedKey: 'A key is already saved for this URL',
    emptyKey: 'Enter the key for this service URL', unavailable: 'Plugin settings are unavailable',
    saving: 'Saving…',
    keyHint: 'Stored in Harness credentials for this service URL.',
    invalidUrl: 'Enter an HTTP(S) API URL without credentials, query, or fragment',
  };
  const zh = {
    title: '识别服务', description: '配置此工具调用的识别服务。',
    url: 'API 基础地址', model: '模型 ID', key: 'API Key', mode: 'OCR 接口',
    chat: '图片对话', native: '专用 OCR', save: '保存', loading: '正在加载配置…',
    saved: '配置已保存', savedKey: '此地址已保存密钥',
    emptyKey: '请输入此服务地址的密钥', unavailable: '插件配置不可用',
    saving: '正在保存…',
    keyHint: '密钥按服务地址保存在 Harness 凭据中。',
    invalidUrl: '请输入不含凭据、查询参数或片段的 HTTP(S) API 地址',
  };

  function apply(ctx) {
    ctx.effect(() => ctx.locale.register(name, { en, zh }));
    function Page({ t, view }) {
      return view === 'summary' ? t('description') : h(Form, { t });
    }
    function Form({ t }) {
      const [config, setConfig] = useState(null);
      const [key, setKey] = useState('');
      const [stored, setStored] = useState('');
      const [status, setStatus] = useState(null);
      const [busy, setBusy] = useState(false);
      useEffect(() => {
        let active = true;
        async function load() {
          const result = await ctx.remote.settings.describe();
          if (!result.ok) throw new Error(result.error.message);
          const row = result.value.namespaces.find(item => item.ns === name);
          if (!row) throw new Error(t('unavailable'));
          if (active) setConfig({ ...row.value, revision: row.revision });
          if (row.value.baseUrl) {
            const ref = await credentialName(name, row.value.baseUrl);
            const result = await ctx.remote.credentials.describe([ref]);
            if (active && result.ok && result.value[ref]?.configured) setStored(row.value.baseUrl);
          }
        }
        load().catch(error => { if (active) setStatus({ error: error.message }); });
        return () => { active = false; };
      }, []);
      if (!config) return h('p', { role: 'status' }, status?.error ?? t('loading'));
      async function save(event) {
        event.preventDefault();
        setBusy(true);
        setStatus(null);
        try {
          const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
          const model = config.model.trim();
          let url;
          try { url = new URL(baseUrl); } catch { throw new Error(t('invalidUrl')); }
          if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
            throw new Error(t('invalidUrl'));
          }
          if (key.trim()) {
            const result = await ctx.remote.credentials.set(await credentialName(name, baseUrl), key.trim());
            if (!result.ok) throw new Error(result.error.message);
            setKey('');
            setStored(baseUrl);
          } else if (baseUrl !== stored) {
            throw new Error(t('emptyKey'));
          }
          const result = await ctx.remote.settings.update(name, {
            baseUrl, model, ...(ocr ? { ocrMode: config.ocrMode } : {}),
          }, config.revision);
          if (!result.ok) throw new Error(result.error.message);
          setConfig({ ...result.value.value, revision: result.value.revision });
          setStatus({ saved: true });
        } catch (error) {
          setStatus({ error: error.message });
        } finally {
          setBusy(false);
        }
      }
      const field = (label, control, hint) => h('label', { className: 'recognition-field' },
        h('span', { className: 'recognition-label' }, t(label)),
        control,
        hint && h('span', { className: 'recognition-hint' }, t(hint)));
      const textField = (id, label, type) => field(label, h(Input, {
        type, value: config[id] ?? '', required: true,
        onChange: e => setConfig({ ...config, [id]: e.target.value }),
      }));
      return h('form', { className: 'agentos-recognition-form', onSubmit: save, 'aria-label': t('title'), 'aria-busy': busy },
        h('fieldset', { className: 'recognition-fields', disabled: busy },
          textField('baseUrl', 'url', 'url'),
          textField('model', 'model', 'text'),
          ocr && field('mode', h('select', {
            className: 'recognition-select',
            value: config.ocrMode, onChange: e => setConfig({ ...config, ocrMode: e.target.value }),
          }, h('option', { value: 'chat' }, t('chat')), h('option', { value: 'native' }, t('native')))),
          field('key', h(Input, {
            type: 'password', autoComplete: 'new-password', value: key, onChange: e => setKey(e.target.value),
          }), config.baseUrl === stored && stored ? 'savedKey' : 'keyHint')),
        h('div', { className: 'recognition-actions' },
          status && h('p', { className: 'recognition-hint', role: status.error ? 'alert' : 'status' }, status.error ?? t('saved')),
          h(Button, { type: 'submit', variant: 'primary', disabled: busy }, t(busy ? 'saving' : 'save'))));
    }
    ctx.effect(() => ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
      name: 'plugins.row.config', key: name + '#' + name, locale: name,
    }, Page)));
  }
  return { apply, inject: ['slots', 'locale', 'remote', 'remote.settings', 'remote.credentials'] };
}
