import { ControllerCard } from "../components/ControllerCard.tsx";
import {
  connectController,
  defaultControllers,
  disconnectController,
  loadControllers,
  onControllerDisconnected,
  saveControllers,
  sendCommand,
  type ControllerSettings,
  type LedCommand,
  type LedConnection,
} from "../lib/index.ts";
import { Body, Display, Loading, Screen, ScrollBody } from "@fm/ui";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, View } from "react-native";

type Slot = 0 | 1;

const SLOTS = [0, 1] as const;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Bluetooth operation failed. Try again.";
}

export default function HomeScreen() {
  const [controllers, setControllers] = useState<[ControllerSettings, ControllerSettings]>(defaultControllers);
  const [connections, setConnections] = useState<Partial<Record<Slot, LedConnection>>>({});
  const [errors, setErrors] = useState<Partial<Record<Slot, string>>>({});
  const [notice, setNotice] = useState("");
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
        if (active) setNotice(`Could not load saved controllers: ${errorMessage(error)}`);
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

  async function updateController(slot: Slot, change: Partial<ControllerSettings>): Promise<boolean> {
    setSavingSlot(slot);
    setErrors((current) => ({ ...current, [slot]: undefined }));
    try {
      const next: [ControllerSettings, ControllerSettings] = [...controllers];
      next[slot] = { ...controllers[slot], ...change };
      if (connections[slot] && next[slot].address !== controllers[slot].address) {
        throw new Error("Disconnect before changing the Bluetooth address.");
      }
      const saved = await saveControllers(next);
      setControllers(saved);
      setNotice(`${saved[slot].name} settings saved on this phone.`);
      return true;
    } catch (error) {
      setErrors((current) => ({ ...current, [slot]: errorMessage(error) }));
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
      setErrors((current) => ({ ...current, [slot]: errorMessage(error) }));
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
      setErrors((current) => ({ ...current, [slot]: errorMessage(error) }));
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
      setErrors((current) => ({ ...current, [slot]: errorMessage(error) }));
    } finally {
      setBusySlot(null);
    }
  }

  if (!loaded) return <Screen><Loading label="Loading controllers..." /></Screen>;

  return (
    <Screen>
      <KeyboardAvoidingView className="flex-1" behavior="height">
        <ScrollBody>
          <View className="gap-2">
            <Display>Home</Display>
            <Body>Connect and control your lights.</Body>
          </View>
          {SLOTS.map((slot) => (
            <ControllerCard
              key={slot}
              settings={controllers[slot]}
              connection={connections[slot]}
              error={errors[slot]}
              busy={busySlot !== null || savingSlot !== null}
              working={busySlot === slot}
              saving={savingSlot === slot}
              onSaveSettings={(change) => updateController(slot, change)}
              onConnect={() => void connect(slot)}
              onDisconnect={() => void disconnect(slot)}
              onCommand={(value) => void command(slot, value)}
            />
          ))}
          {notice ? <Body>{notice}</Body> : null}
        </ScrollBody>
      </KeyboardAvoidingView>
    </Screen>
  );
}
