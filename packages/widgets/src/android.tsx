import {
  FlexWidget,
  registerWidgetTaskHandler,
  requestWidgetUpdate,
  TextWidget,
  type ColorProp,
  type WidgetInfo,
} from "react-native-android-widget";

import type { WidgetController } from "./controller.ts";
import palettes from "./palette.json";
import { setAndroidRefresh } from "./store.ts";
import {
  REFRESH_CLICK_ACTION,
  rowLabel,
  rowsForHeight,
  tileLabel,
  type TileButton,
  type TileModel,
} from "./tile.ts";

export interface TilePalette {
  background: ColorProp;
  surface: ColorProp;
  title: ColorProp;
  text: ColorProp;
  muted: ColorProp;
  buttonBackground: ColorProp;
  buttonText: ColorProp;
}

export const organicPalette = palettes.light as TilePalette;

function clickProps(button: { uri?: string; action?: string; data?: Record<string, string> }) {
  if (button.action) {
    return { clickAction: button.action, clickActionData: button.data ?? {} };
  }
  if (button.uri) {
    return { clickAction: "OPEN_URI", clickActionData: { uri: button.uri } };
  }
  return {};
}

function Button({ button, palette }: { button: TileButton; palette: TilePalette }) {
  return (
    <FlexWidget
      {...clickProps(button)}
      accessibilityLabel={button.label}
      style={{
        backgroundColor: palette.buttonBackground,
        borderRadius: 14,
        paddingHorizontal: 10,
        paddingVertical: 6,
        marginLeft: 6,
      }}
    >
      <TextWidget
        text={button.label}
        maxLines={1}
        style={{ fontSize: 12, fontWeight: "700", color: palette.buttonText }}
      />
    </FlexWidget>
  );
}

export function Tile({
  model,
  palette = organicPalette,
  height,
}: {
  model: TileModel;
  palette?: TilePalette;
  height: number;
}) {
  const rows = model.rows.slice(0, rowsForHeight(height));
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: model.uri }}
      accessibilityLabel={tileLabel(model)}
      style={{
        width: "match_parent",
        height: "match_parent",
        flexDirection: "column",
        backgroundColor: palette.background,
        borderRadius: 20,
        padding: 12,
      }}
    >
      <TextWidget
        text={model.title}
        maxLines={1}
        style={{ fontSize: 13, fontWeight: "700", color: palette.title }}
      />
      {model.status ? (
        <FlexWidget style={{ width: "match_parent", flexDirection: "column", marginTop: 6 }}>
          <TextWidget
            text={model.status.heading}
            maxLines={2}
            style={{ fontSize: 14, color: palette.text }}
          />
          {model.status.body ? (
            <TextWidget
              text={model.status.body}
              maxLines={2}
              style={{ fontSize: 12, color: palette.muted }}
            />
          ) : null}
        </FlexWidget>
      ) : null}
      {model.heading ? (
        <TextWidget
          text={model.heading}
          maxLines={1}
          style={{ fontSize: 20, fontWeight: "800", color: palette.text, marginTop: 4 }}
        />
      ) : null}
      {rows.map((row) => (
        <FlexWidget
          key={row.key}
          {...clickProps({ uri: row.uri ?? model.uri })}
          accessibilityLabel={rowLabel(row)}
          style={{
            width: "match_parent",
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: palette.surface,
            borderRadius: 10,
            paddingHorizontal: 8,
            paddingVertical: 4,
            marginTop: 4,
          }}
        >
          <FlexWidget style={{ flex: 1, flexDirection: "column" }}>
            <TextWidget
              text={row.title}
              maxLines={1}
              truncate="END"
              style={{ fontSize: 13, color: palette.text }}
            />
            {row.detail ? (
              <TextWidget
                text={row.detail}
                maxLines={1}
                style={{ fontSize: 11, color: palette.muted }}
              />
            ) : null}
          </FlexWidget>
          {row.button ? <Button button={row.button} palette={palette} /> : null}
        </FlexWidget>
      ))}
      <FlexWidget style={{ flex: 1 }} />
      <FlexWidget
        style={{ width: "match_parent", flexDirection: "row", alignItems: "center" }}
      >
        <FlexWidget style={{ flex: 1 }}>
          <TextWidget
            text={model.footer ?? ""}
            maxLines={1}
            style={{ fontSize: 10, color: palette.muted }}
          />
        </FlexWidget>
        {model.buttons.map((button) => (
          <Button key={button.label} button={button} palette={palette} />
        ))}
      </FlexWidget>
    </FlexWidget>
  );
}

export interface ThemedTile {
  light: React.JSX.Element;
  dark: React.JSX.Element;
}

export function renderTile(model: TileModel, info: WidgetInfo): ThemedTile {
  return {
    light: <Tile model={model} height={info.height} />,
    dark: <Tile model={model} height={info.height} palette={palettes.dark as TilePalette} />,
  };
}

export interface AndroidWidgetsOptions {
  controller: WidgetController;
  render: (widgetId: string, info: WidgetInfo) => Promise<React.JSX.Element | ThemedTile>;
  actions?: Record<string, (data: Record<string, string>, widgetId: string) => Promise<void>>;
}

function stringData(data: Record<string, unknown> | undefined): Record<string, string> {
  return Object.fromEntries(
    Object.entries(data ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

export function registerAndroidWidgets(options: AndroidWidgetsOptions): void {
  const { controller, render, actions = {} } = options;

  setAndroidRefresh(async (widgetId) => {
    await requestWidgetUpdate({
      widgetName: widgetId,
      renderWidget: (info) => render(widgetId, info),
    });
  });

  registerWidgetTaskHandler(async (props) => {
    const widgetId = props.widgetInfo.widgetName;
    if (!controller.widgetIds.includes(widgetId)) return;
    if (props.widgetAction === "WIDGET_DELETED") return;

    const draw = async () => props.renderWidget(await render(widgetId, props.widgetInfo));

    if (props.widgetAction === "WIDGET_CLICK") {
      if (props.clickAction === REFRESH_CLICK_ACTION) {
        await controller.refresh(widgetId);
      } else {
        const action = props.clickAction ? actions[props.clickAction] : undefined;
        if (action) await action(stringData(props.clickActionData), widgetId);
      }
      await draw();
      return;
    }

    await draw();
    if (props.widgetAction === "WIDGET_RESIZED") return;
    await controller.refresh(widgetId);
    await draw();
  });
}
