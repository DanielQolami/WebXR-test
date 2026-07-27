---
name: nuxt-seo
description: Native Nuxt SEO workflow for Hobby Map. Use for SEO/AEO work involving @nuxtjs/seo, page metadata, canonical or hreflang links, robots and noindex policy, sitemaps, Schema.org, Open Graph images, link checking, or SEO behavior integrated with @nuxtjs/i18n.
---

# Nuxt SEO

Use the installed `@nuxtjs/seo` package as the project SEO boundary. Do not recreate a local SEO module, wrapper composable, locale-path normalizer, or project-specific metadata type.

## Establish source truth

1. Read [the SEO workflow](../../../docs/agents/workflows/seo.md).
2. Read only the relevant section of [the Nuxt SEO handbook](../../../docs/seo/README.md).
3. Inspect `nuxt.config.ts`, the target page, generated `.nuxt` declarations, and installed package types.
4. For changing or uncertain APIs, verify behavior against the current official Nuxt SEO or Nuxt i18n documentation.

Installed declarations and executable configuration outrank prose. Update the handbook and agent workflow when an upgrade changes behavior.

## Keep native ownership

- Configure global URL and indexability through `site`.
- Configure metadata inference through `seo` and pages through `useSeoMeta()`.
- Configure crawler access through `robots`; use `definePageMeta({ robots: false })` for page-owned noindex policy and native `routeRules` for SSR headers across route families.
- Configure discoverable URLs through `sitemap`; use `sitemap.exclude` independently for private route families because page metadata is not a discovery filter.
- Configure identity and page entities through `schemaOrg`, `useSchemaOrg()`, and native `define*` helpers.
- Configure generated social images through `ogImage` and page-local `defineOgImage()`.
- Configure link validation through `linkChecker`.
- Let Nuxt i18n own locale paths, language, direction, canonical, hreflang, `x-default`, and OG locale metadata.

Do not treat noindex or robots.txt as authorization. Auth middleware and server authorization protect private data.

## Implement page metadata

Keep indexable content server-rendered and make metadata match visible content. For reactive values, including translations and async data, use field getters:

```ts
useSeoMeta({
  title: () => t("pages.article.title"),
  description: () => article.value?.summary ?? t("pages.article.fallback"),
});
```

Keep generated images and structured data adjacent instead of hiding them behind another facade. Add Product, Review, FAQ, Article, or other rich-result schema only when the corresponding information is visible on the rendered page.

## Verify the rendered result

For affected locales and routes, inspect server-rendered HTML and headers for title, description, canonical, hreflang, `x-default`, `lang`, `dir`, OG locale, robots directives, and JSON-LD. Check robots.txt and localized sitemap output separately because crawl access, indexing, and discovery are different policies.

Run focused checks, then the repository lint, typecheck, and build commands. After source changes, run `graphify update .`; after skill or agent-context changes, run the context-link audit required by `AGENTS.md`.
