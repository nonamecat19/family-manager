import { createClient, type Client, type Interceptor } from "@connectrpc/connect";
import type { DescService } from "@bufbuild/protobuf";
import { createConnectTransport } from "@connectrpc/connect-web";

import { authInterceptor, type AuthRecovery } from "./authRetry.ts";
import { requestIdInterceptor } from "./requestId.ts";

import { AuthService } from "@fm/sdk/auth/v1/auth_pb";
import type { CaptureService } from "@fm/sdk/capture/v1/capture_pb";
import { FamilyService } from "@fm/sdk/family/v1/family_pb";
import type { FinanceService } from "@fm/sdk/finance/v1/finance_pb";
import { NotesService } from "@fm/sdk/notes/v1/notes_pb";
import { NotificationsService } from "@fm/sdk/notifications/v1/notifications_pb";
import type { RecipesService } from "@fm/sdk/recipes/v1/recipes_pb";
import { TasksService } from "@fm/sdk/tasks/v1/tasks_pb";

const PUBLIC_PROCEDURES = new Set([
  `${AuthService.typeName}/${AuthService.method.login.name}`,
  `${AuthService.typeName}/${AuthService.method.register.name}`,
  `${AuthService.typeName}/${AuthService.method.refresh.name}`,
  `${AuthService.typeName}/${AuthService.method.startDeviceLogin.name}`,
  `${AuthService.typeName}/${AuthService.method.pollDeviceLogin.name}`,
]);

export type ServiceName = "auth" | "capture" | "family" | "finance" | "recipes" | "notes" | "notifications" | "tasks";

export type OptionalServiceName = "capture" | "finance" | "recipes";

export interface ClientsOptions {
  baseUrl: string;
  serviceUrls?: Partial<Record<ServiceName, string>>;
  getAccessToken: () => Promise<string | null>;
  authRecovery?: AuthRecovery;
}

const isPublicProcedure = (service: string, method: string) => PUBLIC_PROCEDURES.has(`${service}/${method}`);

function createTransport(
  url: string,
  getAccessToken: ClientsOptions["getAccessToken"],
  recovery: AuthRecovery | undefined,
  extra: Interceptor[] = [],
) {
  const auth = authInterceptor(isPublicProcedure, getAccessToken, recovery);

  return createConnectTransport({
    baseUrl: url,
    useBinaryFormat: false,
    interceptors: [requestIdInterceptor, auth, ...extra],
  });
}

export interface Clients {
  auth: Client<typeof AuthService>;
  capture: Client<typeof CaptureService>;
  family: Client<typeof FamilyService>;
  finance: Client<typeof FinanceService>;
  recipes: Client<typeof RecipesService>;
  notes: Client<typeof NotesService>;
  notifications: Client<typeof NotificationsService>;
  tasks: Client<typeof TasksService>;
}

interface OptionalService {
  service: DescService;
  interceptors: () => Interceptor[];
}

const optionalServices = new Map<OptionalServiceName, OptionalService>();

export function registerService(
  name: OptionalServiceName,
  service: DescService,
  interceptors: () => Interceptor[] = () => [],
): void {
  optionalServices.set(name, { service, interceptors });
}

export function isServiceRegistered(name: OptionalServiceName): boolean {
  return optionalServices.has(name);
}

const OPTIONAL_SERVICES: readonly OptionalServiceName[] = ["capture", "finance", "recipes"];

export function createClients(opts: ClientsOptions): Clients {
  const urlFor = (service: ServiceName) =>
    opts.serviceUrls?.[service] ?? opts.baseUrl;

  const optionalClient = (name: OptionalServiceName) => {
    const entry = optionalServices.get(name);
    if (!entry) {
      throw new Error(`@fm/api: the ${name} client is not registered; import "@fm/api/services" or "@fm/api/${name}" first`);
    }
    return createClient(entry.service, createTransport(urlFor(name), opts.getAccessToken, opts.authRecovery, entry.interceptors()));
  };

  const clients = {
    auth: createClient(AuthService, createTransport(urlFor("auth"), opts.getAccessToken, opts.authRecovery)),
    family: createClient(FamilyService, createTransport(urlFor("family"), opts.getAccessToken, opts.authRecovery)),
    notes: createClient(NotesService, createTransport(urlFor("notes"), opts.getAccessToken, opts.authRecovery)),
    notifications: createClient(
      NotificationsService,
      createTransport(urlFor("notifications"), opts.getAccessToken, opts.authRecovery),
    ),
    tasks: createClient(TasksService, createTransport(urlFor("tasks"), opts.getAccessToken, opts.authRecovery)),
  } as Clients;

  for (const name of OPTIONAL_SERVICES) {
    if (optionalServices.has(name)) {
      Object.defineProperty(clients, name, { value: optionalClient(name), enumerable: true, writable: true, configurable: true });
      continue;
    }
    let cached: Client<DescService> | undefined;
    Object.defineProperty(clients, name, {
      enumerable: true,
      configurable: true,
      get: () => (cached ??= optionalClient(name)),
      set: (value: Client<DescService>) => {
        cached = value;
      },
    });
  }

  return clients;
}
