export default defineNuxtConfig({
  modules: ["@tresjs/nuxt", "@nuxt/eslint"],

  devtools: {
    enabled: true,
  },

  app: {
    head: {
      title: "TresJS WebXR AR placement",
      meta: [
        {
          name: "description",
          content:
            "A Nuxt 4 and TresJS example for WebXR surface placement, anchors, and pointer rotation.",
        },
        {
          name: "viewport",
          content:
            "width=device-width, initial-scale=1, viewport-fit=cover",
        },
        {
          name: "theme-color",
          content: "#07111f",
        },
      ],
    },
  },

  css: ["~/assets/css/main.css"],

  // The default permissions-policy allowlist is self. Keeping it explicit
  // also makes accidental reverse-proxy/header regressions easier to spot.
  routeRules: {
    "/**": {
      headers: {
        "Permissions-Policy": "xr-spatial-tracking=(self)",
      },
    },
  },

  devServer: {
    host: "0.0.0.0",
    port: 2030,
  },

  compatibilityDate: "2026-07-23",

  eslint: {
    config: {
      stylistic: {
        braceStyle: "stroustrup",
        commaDangle: "always-multiline",
        quotes: "double",
        semi: true,
      },
    },
  },
});
