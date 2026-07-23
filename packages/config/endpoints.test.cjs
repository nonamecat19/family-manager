const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { ENDPOINTS, apiEnv, resolveEndpoints } = require("./endpoints.cjs");

const APPS = path.resolve(__dirname, "..", "..", "apps");

const SNAPSHOT = {
  "finance": {
    "production": {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      "apiEnv": "production",
      "telegramBot": "",
      "apiBaseUrl": "https://finance.nonamecat.pp.ua",
      "serviceUrls": {
        "auth": "https://auth.nonamecat.pp.ua",
        "family": "https://family.nonamecat.pp.ua",
        "notifications": "https://notifications.nonamecat.pp.ua",
        "finance": "https://finance.nonamecat.pp.ua",
        "capture": "https://capture.nonamecat.pp.ua"
      }
    },
    "local": {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      "apiEnv": "local",
      "telegramBot": "",
      "apiBaseUrl": "http://localhost:8083",
      "serviceUrls": {
        "auth": "http://localhost:8081",
        "family": "http://localhost:8082",
        "notifications": "http://localhost:8087",
        "finance": "http://localhost:8083",
        "capture": "http://localhost:8089"
      }
    },
    "emulator": {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      "apiEnv": "emulator",
      "telegramBot": "",
      "apiBaseUrl": "http://10.0.2.2:8083",
      "serviceUrls": {
        "auth": "http://10.0.2.2:8081",
        "family": "http://10.0.2.2:8082",
        "notifications": "http://10.0.2.2:8087",
        "finance": "http://10.0.2.2:8083",
        "capture": "http://10.0.2.2:8089"
      }
    }
  },
  "notes": {
    "production": {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      "apiEnv": "production",
      "telegramBot": "",
      "nativeRichText": false,
      "apiBaseUrl": "https://notes.nonamecat.pp.ua",
      "serviceUrls": {
        "auth": "https://auth.nonamecat.pp.ua",
        "family": "https://family.nonamecat.pp.ua",
        "notifications": "https://notifications.nonamecat.pp.ua",
        "notes": "https://notes.nonamecat.pp.ua",
        "tasks": "https://tasks.nonamecat.pp.ua"
      }
    },
    "local": {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      "apiEnv": "local",
      "telegramBot": "",
      "nativeRichText": false,
      "apiBaseUrl": "http://localhost:8085",
      "serviceUrls": {
        "auth": "http://localhost:8081",
        "family": "http://localhost:8082",
        "notifications": "http://localhost:8087",
        "notes": "http://localhost:8085",
        "tasks": "http://localhost:8088"
      }
    },
    "emulator": {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      "apiEnv": "emulator",
      "telegramBot": "",
      "nativeRichText": false,
      "apiBaseUrl": "http://10.0.2.2:8085",
      "serviceUrls": {
        "auth": "http://10.0.2.2:8081",
        "family": "http://10.0.2.2:8082",
        "notifications": "http://10.0.2.2:8087",
        "notes": "http://10.0.2.2:8085",
        "tasks": "http://10.0.2.2:8088"
      }
    }
  },
  "recipes": {
    "production": {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      "apiEnv": "production",
      "telegramBot": "",
      "apiBaseUrl": "https://recipes.nonamecat.pp.ua",
      "serviceUrls": {
        "auth": "https://auth.nonamecat.pp.ua",
        "family": "https://family.nonamecat.pp.ua",
        "notifications": "https://notifications.nonamecat.pp.ua",
        "recipes": "https://recipes.nonamecat.pp.ua"
      }
    },
    "local": {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      "apiEnv": "local",
      "telegramBot": "",
      "apiBaseUrl": "http://localhost:8084",
      "serviceUrls": {
        "auth": "http://localhost:8081",
        "family": "http://localhost:8082",
        "notifications": "http://localhost:8087",
        "recipes": "http://localhost:8084"
      }
    },
    "emulator": {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      "apiEnv": "emulator",
      "telegramBot": "",
      "apiBaseUrl": "http://10.0.2.2:8084",
      "serviceUrls": {
        "auth": "http://10.0.2.2:8081",
        "family": "http://10.0.2.2:8082",
        "notifications": "http://10.0.2.2:8087",
        "recipes": "http://10.0.2.2:8084"
      }
    }
  },
  "tasks": {
    "production": {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      "apiEnv": "production",
      "telegramBot": "",
      "googleWebClientId": "",
      "apiBaseUrl": "https://tasks.nonamecat.pp.ua",
      "serviceUrls": {
        "auth": "https://auth.nonamecat.pp.ua",
        "family": "https://family.nonamecat.pp.ua",
        "notifications": "https://notifications.nonamecat.pp.ua",
        "finance": "https://finance.nonamecat.pp.ua",
        "recipes": "https://recipes.nonamecat.pp.ua",
        "notes": "https://notes.nonamecat.pp.ua",
        "tasks": "https://tasks.nonamecat.pp.ua"
      }
    },
    "local": {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      "apiEnv": "local",
      "telegramBot": "",
      "googleWebClientId": "",
      "apiBaseUrl": "http://localhost:8088",
      "serviceUrls": {
        "auth": "http://localhost:8081",
        "family": "http://localhost:8082",
        "notifications": "http://localhost:8087",
        "finance": "http://localhost:8083",
        "recipes": "http://localhost:8084",
        "notes": "http://localhost:8085",
        "tasks": "http://localhost:8088"
      }
    },
    "emulator": {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      "apiEnv": "emulator",
      "telegramBot": "",
      "googleWebClientId": "",
      "apiBaseUrl": "http://10.0.2.2:8088",
      "serviceUrls": {
        "auth": "http://10.0.2.2:8081",
        "family": "http://10.0.2.2:8082",
        "notifications": "http://10.0.2.2:8087",
        "finance": "http://10.0.2.2:8083",
        "recipes": "http://10.0.2.2:8084",
        "notes": "http://10.0.2.2:8085",
        "tasks": "http://10.0.2.2:8088"
      }
    }
  }
};

function withEnv(vars, run) {
  const saved = { ...process.env };
  for (const key of Object.keys(process.env)) if (key.startsWith("EXPO_PUBLIC_")) delete process.env[key];
  Object.assign(process.env, vars);
  try {
    return run();
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
}

function loadExtra(app, vars) {
  return withEnv(vars, () => {
    const file = require.resolve(path.join(APPS, app, "app.config.js"));
    delete require.cache[file];
    return require(file).expo.extra;
  });
}

for (const [app, envs] of Object.entries(SNAPSHOT)) {
  for (const [name, extra] of Object.entries(envs)) {
    test(`${app} resolves the same extra for ${name}`, () => {
      assert.equal(JSON.stringify(loadExtra(app, { EXPO_PUBLIC_API_ENV: name })), JSON.stringify(extra));
    });

    test(`the table gives ${app} the same service urls for ${name}`, () => {
      const services = Object.keys(extra.serviceUrls);
      assert.equal(JSON.stringify(resolveEndpoints(name, services, {})), JSON.stringify(extra.serviceUrls));
    });
  }

  test(`${app} defaults to production like the table`, () => {
    assert.equal(loadExtra(app, {}).apiEnv, apiEnv({}));
    assert.deepEqual(loadExtra(app, {}), envs.production);
  });

  test(`${app} and the table refuse an unknown env with the same text`, () => {
    const services = Object.keys(envs.production.serviceUrls);
    let refusal;
    assert.throws(() => loadExtra(app, { EXPO_PUBLIC_API_ENV: "prod" }), (error) => {
      refusal = error.message;
      return true;
    });
    assert.throws(() => resolveEndpoints("prod", services, {}), { message: refusal });
  });

  test(`${app} and the table apply the same EXPO_PUBLIC_<SERVICE>_URL overrides`, () => {
    const services = Object.keys(envs.production.serviceUrls);
    const vars = Object.fromEntries(services.map((service) => [`EXPO_PUBLIC_${service.toUpperCase()}_URL`, `https://${service}.example.test`]));
    for (const name of Object.keys(ENDPOINTS)) {
      const extra = loadExtra(app, { ...vars, EXPO_PUBLIC_API_ENV: name });
      assert.deepEqual(resolveEndpoints(name, services, vars), extra.serviceUrls);
    }
  });
}

test("the table has the same services in every env", () => {
  const [first, ...rest] = Object.values(ENDPOINTS).map((endpoints) => Object.keys(endpoints));
  for (const keys of rest) assert.deepEqual(keys, first);
  assert.deepEqual(Object.keys(ENDPOINTS), ["production", "local", "emulator"]);
});

test("apiEnv reads EXPO_PUBLIC_API_ENV and defaults to production", () => {
  assert.equal(apiEnv({}), "production");
  assert.equal(apiEnv({ EXPO_PUBLIC_API_ENV: "local" }), "local");
});

test("an override wins even when it is empty, as ?? does today", () => {
  assert.deepEqual(resolveEndpoints("local", ["auth"], { EXPO_PUBLIC_AUTH_URL: "" }), { auth: "" });
});

test("an unknown service or an inherited key is refused", () => {
  assert.throws(() => resolveEndpoints("production", ["billing"], {}), /unknown service "billing"/);
  assert.throws(() => resolveEndpoints("toString", ["auth"], {}), /EXPO_PUBLIC_API_ENV must be one of production, local, emulator, got "toString"/);
});
