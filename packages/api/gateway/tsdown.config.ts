import { clientBundle } from '../../client/tsdown.client.ts'

export default clientBundle(import.meta.dirname, ['lib/types/index.js'], {
  dualClient: true,
  provides: {
    '@deepseek-ai/dsh-api-gateway/client': 'src/client/legacy-gateway.ts',
  },
})
