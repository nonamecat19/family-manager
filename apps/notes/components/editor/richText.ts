import Constants from "expo-constants";

const extra = Constants.expoConfig?.extra as { nativeRichText?: boolean } | undefined;

export const NATIVE_RICH_TEXT = extra?.nativeRichText === true;
