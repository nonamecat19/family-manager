import BleManager from "react-native-ble-manager";

import { commandFrame, type LedCommand } from "./commands.ts";
import type { LedConnection } from "./connection.ts";

export async function sendCommand(connection: LedConnection, command: LedCommand): Promise<void> {
  const frame = commandFrame(connection.profile, command);
  if (connection.withResponse) {
    await BleManager.write(connection.deviceId, connection.service, connection.characteristic, frame);
    return;
  }
  await BleManager.writeWithoutResponse(connection.deviceId, connection.service, connection.characteristic, frame);
}
