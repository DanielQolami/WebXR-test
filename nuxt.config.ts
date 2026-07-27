export default defineNuxtConfig({
  modules: [
    "@tresjs/nuxt",
    "./modules/nuxt-immersive-ar/module",
    "@nuxt/eslint",
    "@nuxtjs/seo",
  ],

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

  immersiveAr: {
    engines: {
      webxr: true,
      modelViewer: true,
      mindAr: true,
      arJs: true,
      locAr: true,
    },
    features: [
      "room",
      "immersive-ar",
      "image-tracking",
      "face-tracking",
      "marker-tracking",
      "location-ar",
    ],
    permissionsPolicy: "merge-self",
  },

  // The project does not currently publish generated social cards.
  ogImage: {
    enabled: false,
  },
});
