import withNuxt from "./.nuxt/eslint.config.mjs";

export default withNuxt({
  rules: {
    "@stylistic/operator-linebreak": ["error", "after"],
    "curly": ["error", "all"],
    "vue/block-order": [
      "error",
      {
        order: ["script", "template", "style"],
      },
    ],
    "vue/v-slot-style": [
      "error",
      {
        atComponent: "v-slot",
        default: "longform",
        named: "longform",
      },
    ],
  },
});
