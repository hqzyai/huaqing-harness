import { clientBundle } from '../tsdown.client.ts'

export default clientBundle(
  import.meta.dirname,
  ['lib/types/index.js'],
  {
    lib: {
      copy: [{
        from: 'src/styles/{brand-font.css,montserrat-*.woff2,Montserrat-OFL.txt,huaqing-font.css,huaqing-brand.css}',
        to: 'lib/styles',
      }, {
        from: 'src/client/assets/fonts/*OFL.txt',
        to: 'lib/assets/fonts',
      }],
    },
  },
)
