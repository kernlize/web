import { defineConfig } from 'vitepress';
import { collectPage, markdownAlternate, writeAgentOutput } from './agent-output';
import { structuredData } from './structured-data';

const base = process.env.VITEPRESS_BASE ?? '/docs/';

const rControl = /[\u0000-\u001f]/g;
const rSpecial = /[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g;
const rCombining = /[\u0300-\u036F]/g;

/**
 * VitePress's default heading slug, except that a `D-NNN · title` heading from DECISIONS.md gets the short anchor `d-nnn`.
 * @param title Heading text.
 * @returns The anchor id.
 */
function slugify(title: string): string {
  const decision = title.match(/^D-(\d{3}) ·/);
  if (decision) return `d-${decision[1]}`;
  return title
    .normalize('NFKD')
    .replace(rCombining, '')
    .replace(rControl, '')
    .replace(rSpecial, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^(\d)/, '_$1')
    .toLowerCase();
}

export const sidebar = [
  {
    text: 'Start',
    items: [
      { text: 'Overview', link: '/' },
      { text: 'Alpha status', link: '/alpha-status' },
      { text: 'Roadmap', link: '/roadmap' },
      { text: 'Changelog', link: '/changelog' },
      { text: 'Agent access', link: '/agent-access' },
      { text: 'Decisions', link: '/decisions' },
    ],
  },
  {
    text: 'Concepts',
    items: [
      { text: 'Architecture', link: '/concepts/architecture' },
      { text: 'Kernel, modules and presets', link: '/concepts/kernel-modules-and-presets' },
      { text: 'Asks', link: '/concepts/asks' },
      { text: 'Guard', link: '/concepts/guard' },
      { text: 'Identity and grants', link: '/concepts/identity-and-grants' },
      { text: 'Messaging', link: '/concepts/messaging' },
      { text: 'Bridges', link: '/concepts/bridges' },
      { text: 'Connected programs', link: '/concepts/download-programs' },
      { text: 'Secrets', link: '/concepts/secrets' },
      { text: 'Relay tiers', link: '/concepts/relay-tiers' },
      { text: 'Inbox, outbox and finding servers', link: '/concepts/inbox-outbox-and-servers' },
      { text: 'Persistence', link: '/concepts/persistence' },
      { text: 'Layouts', link: '/concepts/layouts' },
      { text: 'Applets under kernl', link: '/concepts/applets-under-kernl' },
      { text: 'Media', link: '/concepts/media' },
      { text: 'The store and intents', link: '/concepts/store-and-intents' },
      { text: 'Scrolls', link: '/concepts/scrolls' },
      { text: 'Notifications', link: '/concepts/notifications' },
    ],
  },
  {
    text: 'Tutorials',
    items: [
      { text: 'Run the shell', link: '/tutorials/run-the-shell' },
      { text: 'Write an applet', link: '/tutorials/write-an-applet' },
      { text: 'Build a shell with your own UX', link: '/tutorials/build-a-shell' },
    ],
  },
  {
    text: 'How-tos',
    items: [
      { text: 'How-to index', link: '/how-tos/' },
      { text: 'Inspect an applet\'s messages', link: '/how-tos/inspect-applet-messages' },
      { text: 'Change the guard profile', link: '/how-tos/change-guard-profile' },
      { text: 'Change the firewall rules', link: '/how-tos/change-firewall-rules' },
      { text: 'Write a module', link: '/how-tos/write-a-module' },
      { text: 'Write a scroll', link: '/how-tos/write-a-scroll' },
      { text: 'Replace a module', link: '/how-tos/replace-a-module' },
      { text: 'Render an ask your own way', link: '/how-tos/render-an-ask' },
      { text: 'Compose notifications', link: '/how-tos/compose-notifications' },
      { text: 'Add a messaging provider', link: '/how-tos/add-a-messaging-provider' },
      { text: 'Add a bridge backend', link: '/how-tos/add-a-bridge-backend' },
      { text: 'Add a cache backend', link: '/how-tos/add-a-cache-backend' },
      { text: 'Connect a program', link: '/how-tos/connect-a-download-program' },
      { text: 'Swap the secrets provider', link: '/how-tos/swap-the-secrets-provider' },
      { text: 'Grant and revoke', link: '/how-tos/grant-and-revoke' },
      { text: "Change the shell's layout", link: '/how-tos/change-the-shells-layout' },
      { text: 'Write your own window manager', link: '/how-tos/write-a-window-manager' },
      { text: 'Deploy', link: '/how-tos/deploy' },
      { text: 'Publish packages', link: '/how-tos/publish-packages' },
    ],
  },
  {
    text: 'Guides',
    items: [{ text: 'Troubleshooting', link: '/guides/troubleshooting' }],
  },
  {
    text: 'Packages',
    items: [
      { text: 'Packages', link: '/packages/' },
      { text: '@kernlize/guard', link: '/packages/guard' },
      { text: '@kernlize/messaging', link: '/packages/messaging' },
      { text: '@kernlize/bridges', link: '/packages/bridges' },
      { text: '@kernlize/kernel', link: '/packages/kernel' },
      { text: '@kernlize/modules', link: '/packages/modules' },
      { text: '@kernlize/preset', link: '/packages/preset' },
      { text: '@kernlize/core', link: '/packages/core' },
      { text: '@kernlize/ui-model', link: '/packages/ui-model' },
    ],
  },
  {
    text: 'Reference',
    items: [
      { text: 'API reference', link: '/reference/api' },
      { text: 'Error reasons', link: '/reference/errors' },
    ],
  },
  {
    text: 'Policies',
    items: [
      { text: 'Policy index', link: '/policies/' },
      { text: 'Public vocabulary', link: '/policies/public-vocabulary' },
      { text: 'Security posture', link: '/policies/security-posture' },
      { text: 'Spec conformance', link: '/policies/spec-conformance' },
    ],
  },
];

export default defineConfig({
  title: 'kernl',
  description: 'Developer documentation for kernl, an opinionated shell for sandboxed web applets built on the kehto toolkit.',
  base,
  cleanUrls: true,
  lastUpdated: true,
  lang: 'en-US',
  appearance: 'dark',
  // TypeDoc writes docs/api after the VitePress build; the pages build copies it next to this site.
  ignoreDeadLinks: [/^\/api\//, /^\.\.\/api\//],
  markdown: { anchor: { slugify } },
  head: [['meta', { name: 'color-scheme', content: 'dark light' }]],
  transformPageData: collectPage,
  transformHead: ({ pageData }) => [...markdownAlternate(pageData, base), ...structuredData(pageData)],
  buildEnd: (siteConfig) => writeAgentOutput(siteConfig, sidebar),
  themeConfig: {
    search: { provider: 'local' },
    outline: [2, 3],
    nav: [
      { text: 'Start', link: '/' },
      { text: 'Concepts', link: '/concepts/architecture' },
      { text: 'Tutorials', link: '/tutorials/run-the-shell' },
      { text: 'How-tos', link: '/how-tos/' },
      { text: 'Packages', link: '/packages/' },
      { text: 'API', link: '/reference/api' },
    ],
    sidebar,
    footer: {
      message: 'MIT licensed. Protocol authority: NIP-5D (nostr-protocol/nips PR #2303) and the NAPs (napplet/naps).',
    },
  },
});
