const ENDPOINTS = {
  production: {
    auth: "https://auth.nonamecat.pp.ua",
    family: "https://family.nonamecat.pp.ua",
    finance: "https://finance.nonamecat.pp.ua",
    recipes: "https://recipes.nonamecat.pp.ua",
    notes: "https://notes.nonamecat.pp.ua",
    notifications: "https://notifications.nonamecat.pp.ua",
    tasks: "https://tasks.nonamecat.pp.ua",
    capture: "https://capture.nonamecat.pp.ua",
  },
  local: {
    auth: "http://localhost:8081",
    family: "http://localhost:8082",
    finance: "http://localhost:8083",
    recipes: "http://localhost:8084",
    notes: "http://localhost:8085",
    notifications: "http://localhost:8087",
    tasks: "http://localhost:8088",
    capture: "http://localhost:8089",
  },
  emulator: {
    auth: "http://10.0.2.2:8081",
    family: "http://10.0.2.2:8082",
    finance: "http://10.0.2.2:8083",
    recipes: "http://10.0.2.2:8084",
    notes: "http://10.0.2.2:8085",
    notifications: "http://10.0.2.2:8087",
    tasks: "http://10.0.2.2:8088",
    capture: "http://10.0.2.2:8089",
  },
};

function apiEnv(env = process.env) {
  return env.EXPO_PUBLIC_API_ENV ?? "production";
}

function resolveEndpoints(name, services, env = process.env) {
  if (!Object.hasOwn(ENDPOINTS, name)) {
    throw new Error(
      `EXPO_PUBLIC_API_ENV must be one of ${Object.keys(ENDPOINTS).join(", ")}, got "${name}". ` +
        `A typo here would otherwise silently fall back to a backend you did not mean to use.`,
    );
  }
  const endpoints = ENDPOINTS[name];
  return Object.fromEntries(
    services.map((service) => {
      if (!Object.hasOwn(endpoints, service)) throw new Error(`unknown service "${service}"`);
      return [service, env[`EXPO_PUBLIC_${service.toUpperCase()}_URL`] ?? endpoints[service]];
    }),
  );
}

module.exports = { ENDPOINTS, apiEnv, resolveEndpoints };
