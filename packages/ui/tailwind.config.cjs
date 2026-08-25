module.exports = {
  content: ["./src/**/*.{ts,tsx}", "./.storybook/**/*.{ts,tsx}"],
  presets: [
    require("nativewind/preset"),
    require("@fm/config/tailwind.preset.cjs"),
    require("@fm/config/organic.preset.cjs"),
  ],
};
