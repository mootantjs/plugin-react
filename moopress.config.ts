import type { MoopressConfig } from 'moopress'

export default {
  author: {
    url: 'https://azat.io/?utm_source=mootant-plugin-react&utm_medium=referral',
    name: 'Azat S.',
  },
  description:
    'Find the gaps in your React tests. The plugin breaks your components the way real bugs do.',
  analytics: {
    fathom: {
      site: 'VLXFRDBU',
    },
  },
  plugin: {
    entry: './index.ts',
  },
  hosting: 'netlify',
} satisfies MoopressConfig
