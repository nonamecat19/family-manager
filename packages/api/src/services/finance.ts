import { FinanceService } from "@fm/sdk/finance/v1/finance_pb";

import { registerService } from "../client.ts";
import { idempotencyInterceptor } from "../idempotency.ts";

registerService("finance", FinanceService, () => [idempotencyInterceptor()]);
