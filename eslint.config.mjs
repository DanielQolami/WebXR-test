import withNuxt from "./.nuxt/eslint.config.mjs";

export default withNuxt({
  name: "project/source-conventions",
  files: ["**/*.{js,mjs,cjs,ts,vue}"],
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
