import type { Locale } from '@/lib/i18n';

export const legacyGuideRedirects = {
  'guide/start': {
    en: '/docs/introduction/',
    zh: '/zh/docs/introduction/',
  },
  'guide/start/quick-start': {
    en: '/docs/getting-started/first-release/',
    zh: '/zh/docs/getting-started/first-release/',
  },
  'guide/commands/init': {
    en: '/docs/commands/init/',
    zh: '/zh/docs/commands/init/',
  },
  'guide/commands/commit': {
    en: '/docs/commands/commit/',
    zh: '/zh/docs/commands/commit/',
  },
  'guide/commands/status': {
    en: '/docs/commands/status/',
    zh: '/zh/docs/commands/status/',
  },
  'guide/commands/version': {
    en: '/docs/commands/version/',
    zh: '/zh/docs/commands/version/',
  },
  'guide/commands/publish': {
    en: '/docs/commands/publish/',
    zh: '/zh/docs/commands/publish/',
  },
  'guide/commands/ci': {
    en: '/docs/commands/ci/',
    zh: '/zh/docs/commands/ci/',
  },
  'guide/commands/mcp': {
    en: '/docs/automation/mcp/',
    zh: '/zh/docs/automation/mcp/',
  },
  'guide/configuration/config-file': {
    en: '/docs/configuration/reference/',
    zh: '/zh/docs/configuration/reference/',
  },
  'guide/configuration/resolvers': {
    en: '/docs/workspace/package-discovery/',
    zh: '/zh/docs/workspace/package-discovery/',
  },
  'guide/advanced/changeset-format': {
    en: '/docs/workflow/changesets/',
    zh: '/zh/docs/workflow/changesets/',
  },
} as const;

export type LegacyGuidePath = keyof typeof legacyGuideRedirects;

export const legacyGuidePaths = Object.keys(
  legacyGuideRedirects,
) as LegacyGuidePath[];

export function getLegacyDestination(
  path: string,
  locale: Locale,
): string | undefined {
  const redirect = legacyGuideRedirects[path as LegacyGuidePath];
  return redirect?.[locale];
}
