import { useI18n } from "../components/i18n/index.ts";
import {
  connectController,
  defaultControllers,
  describeError,
  disconnectController,
  HomeError,
  PICKER_WHITE,
  PRESET_COLORS,
  loadControllers,
  onControllerDisconnected,
  saveControllers,
  sendCommand,
  shownName,
  storedName,
  type ControllerSettings,
  type LedCommand,
  type LedConnection,
  type Slot,
} from "../lib/index.ts";
import { Loading, Screen, Text } from "@fm/ui/core";
import { ControllerCard, HomeLayout } from "@fm/ui/home";
import { useEffect, useState } from "react";

const SLOTS = [0, 1] as const;

export default function HomeScreen() {
  const { locale, setLocale, t } = useI18n();
  const [controllers, setControllers] = useState<[ControllerSettings, ControllerSettings]>(defaultControllers);
  const [connections, setConnections] = useState<Partial<Record<Slot, LedConnection>>>({});
  const [errors, setErrors] = useState<Partial<Record<Slot, unknown>>>({});
  const [loadError, setLoadError] = useState<unknown>(null);
  const [savedSlot, setSavedSlot] = useState<Slot | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [savingSlot, setSavingSlot] = useState<Slot | null>(null);
  const [busySlot, setBusySlot] = useState<Slot | null>(null);

  useEffect(() => {
    let active = true;
    loadControllers()
      .then((values) => {
        if (active) setControllers(values);
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    const unsubscribe = onControllerDisconnected((address) => {
      setConnections((current) => {
        const next = { ...current };
        for (const slot of SLOTS) {
          if (next[slot]?.address === address) delete next[slot];
        }
        return next;
      });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  function reason(error: unknown): string {
    const { key, params } = describeError(error);
    return t(key, params);
  }

  const nameOf = (slot: Slot) => shownName(slot, controllers[slot].name, t);

  async function updateController(slot: Slot, change: Partial<ControllerSettings>): Promise<boolean> {
    setSavingSlot(slot);
    setErrors((current) => ({ ...current, [slot]: undefined }));
    try {
      const next: [ControllerSettings, ControllerSettings] = [...controllers];
      next[slot] = { ...controllers[slot], ...change };
      if (change.name !== undefined) next[slot].name = storedName(slot, change.name, t);
      if (connections[slot] && next[slot].address !== controllers[slot].address) {
        throw new HomeError("error.disconnectFirst");
      }
      const saved = await saveControllers(next);
      setControllers(saved);
      setLoadError(null);
      setSavedSlot(slot);
      return true;
    } catch (error) {
      setErrors((current) => ({ ...current, [slot]: error }));
      return false;
    } finally {
      setSavingSlot(null);
    }
  }

  async function connect(slot: Slot) {
    setBusySlot(slot);
    setErrors((current) => ({ ...current, [slot]: undefined }));
    try {
      const connection = await connectController(controllers[slot].address);
      setConnections((current) => ({ ...current, [slot]: connection }));
    } catch (error) {
      setErrors((current) => ({ ...current, [slot]: error }));
    } finally {
      setBusySlot(null);
    }
  }

  async function disconnect(slot: Slot) {
    const connection = connections[slot];
    if (!connection) return;
    setBusySlot(slot);
    setErrors((current) => ({ ...current, [slot]: undefined }));
    try {
      await disconnectController(connection.address);
      setConnections((current) => ({ ...current, [slot]: undefined }));
    } catch (error) {
      setErrors((current) => ({ ...current, [slot]: error }));
    } finally {
      setBusySlot(null);
    }
  }

  async function command(slot: Slot, value: LedCommand) {
    const connection = connections[slot];
    if (!connection) return;
    setBusySlot(slot);
    setErrors((current) => ({ ...current, [slot]: undefined }));
    try {
      await sendCommand(connection, value);
    } catch (error) {
      setErrors((current) => ({ ...current, [slot]: error }));
    } finally {
      setBusySlot(null);
    }
  }

  if (!loaded) return <Screen><Loading label={t("screen.loading")} /></Screen>;

  return (
    <Screen>
      <HomeLayout title={t("app.title")} intro={t("screen.intro")} language={locale} onLanguage={setLocale}>
        {SLOTS.map((slot) => (
          <ControllerCard
            key={slot}
            settings={{ ...controllers[slot], name: nameOf(slot) }}
            text={t}
            profile={connections[slot]?.profile}
            presets={PRESET_COLORS}
            initialColor={PICKER_WHITE}
            error={errors[slot] === undefined ? undefined : reason(errors[slot])}
            busy={busySlot !== null || savingSlot !== null}
            working={busySlot === slot}
            saving={savingSlot === slot}
            onSaveSettings={(change) => updateController(slot, change)}
            onConnect={() => void connect(slot)}
            onDisconnect={() => void disconnect(slot)}
            onCommand={(value) => void command(slot, value)}
          />
        ))}
        {loadError === null ? null : <Text variant="small" tone="muted">{t("screen.loadFailed")}</Text>}
        {savedSlot === null ? null : <Text variant="small" tone="muted">{t("screen.saved", { name: nameOf(savedSlot) })}</Text>}
      </HomeLayout>
    </Screen>
  );
}
