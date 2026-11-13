import { CaptureService } from "@fm/sdk/capture/v1/capture_pb";

import { registerService } from "../client.ts";

registerService("capture", CaptureService);
