const CELL_DP = 70;
const CELL_INSET_DP = 30;

const SIZE_PATTERN = /^([1-9])x([1-9])$/;

function parseSize(size) {
  const match = SIZE_PATTERN.exec(size);
  if (!match) throw new Error(`unknown widget size "${size}"`);
  return { cols: Number(match[1]), rows: Number(match[2]) };
}

function cellsToDp(cells) {
  return `${cells * CELL_DP - CELL_INSET_DP}dp`;
}

function androidWidget(widget) {
  if (!widget.name) throw new Error("widget name is required");
  if (!Array.isArray(widget.sizes) || widget.sizes.length === 0) {
    throw new Error(`widget "${widget.name}" declares no sizes`);
  }
  const parsed = widget.sizes.map(parseSize);
  const minCols = Math.min(...parsed.map((p) => p.cols));
  const minRows = Math.min(...parsed.map((p) => p.rows));
  const maxCols = Math.max(...parsed.map((p) => p.cols));
  const maxRows = Math.max(...parsed.map((p) => p.rows));
  const horizontal = maxCols > minCols;
  const vertical = maxRows > minRows;
  let resizeMode = "none";
  if (horizontal && vertical) resizeMode = "horizontal|vertical";
  else if (horizontal) resizeMode = "horizontal";
  else if (vertical) resizeMode = "vertical";
  return {
    name: widget.name,
    label: widget.label ?? widget.name,
    description: widget.description,
    minWidth: cellsToDp(minCols),
    minHeight: cellsToDp(minRows),
    targetCellWidth: minCols,
    targetCellHeight: minRows,
    maxResizeWidth: cellsToDp(maxCols),
    maxResizeHeight: cellsToDp(maxRows),
    resizeMode,
    updatePeriodMillis: 0,
  };
}

function appGroupFor(config) {
  const bundleIdentifier = config.ios && config.ios.bundleIdentifier;
  if (!bundleIdentifier) {
    throw new Error("@fm/widgets: ios.bundleIdentifier is required to derive the App Group");
  }
  return `group.${bundleIdentifier}`;
}

function withSharedGroup(config) {
  const appGroup = appGroupFor(config);
  const entitlements = (config.ios && config.ios.entitlements) || {};
  const groups = new Set(entitlements["com.apple.security.application-groups"] || []);
  groups.add(appGroup);
  const keychain = new Set(entitlements["keychain-access-groups"] || []);
  keychain.add(`$(AppIdentifierPrefix)${config.ios.bundleIdentifier}`);
  keychain.add(`$(AppIdentifierPrefix)${appGroup}`);
  return {
    ...config,
    ios: {
      ...config.ios,
      entitlements: {
        ...entitlements,
        "com.apple.security.application-groups": [...groups],
        "keychain-access-groups": [...keychain],
      },
      infoPlist: {
        ...((config.ios && config.ios.infoPlist) || {}),
        FMWidgetAppGroup: appGroup,
        FMKeychainPrefix: "$(AppIdentifierPrefix)",
        FMKeychainLegacyGroup: `$(AppIdentifierPrefix)${config.ios.bundleIdentifier}`,
      },
    },
    extra: {
      ...(config.extra || {}),
      widgets: {
        ...((config.extra && config.extra.widgets) || {}),
        appGroup,
      },
    },
  };
}

function resolveFrom(config, request) {
  const root = config._internal && config._internal.projectRoot;
  const paths = root ? [root, __dirname] : [__dirname];
  return require(require.resolve(request, { paths }));
}

function withWidgets(config, params) {
  const widgets = (params && params.widgets) || [];
  if (widgets.length === 0) throw new Error("@fm/widgets: no widgets declared");

  const androidPlugin = resolveFrom(config, "react-native-android-widget/app.plugin.js");
  const targetsPlugin = resolveFrom(config, "@bacons/apple-targets/app.plugin.js");
  const backgroundPlugin = resolveFrom(config, "expo-background-task/app.plugin.js");

  let next = withSharedGroup(config);
  next = (androidPlugin.default || androidPlugin)(next, {
    widgets: widgets.map(androidWidget),
  });
  const targetProps = process.env.FM_APPLE_TEAM_ID
    ? { appleTeamId: process.env.FM_APPLE_TEAM_ID }
    : {};
  next = (targetsPlugin.default || targetsPlugin)(next, targetProps);
  next = (backgroundPlugin.default || backgroundPlugin)(next);
  return next;
}

module.exports = withWidgets;
module.exports.androidWidget = androidWidget;
module.exports.appGroupFor = appGroupFor;
module.exports.withSharedGroup = withSharedGroup;
module.exports.cellsToDp = cellsToDp;
