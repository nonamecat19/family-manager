import { execFileSync } from "node:child_process";
import https from "node:https";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
export const CLUSTER = process.env.K8S_CLUSTER || "fm-local";
const CONTEXT = `k3d-${CLUSTER}`;
const KUBECONFIG = path.join(ROOT, ".k8s-tools", `kubeconfig-${CLUSTER}`);
const KUBECTL = path.join(ROOT, ".k8s-tools", "bin", "kubectl");
const HTTPS_PORT = Number(process.env.K8S_HTTPS_PORT || 18443);
export const NAMESPACE = "family-manager";

export function kubectl(args, options = {}) {
  return execFileSync(KUBECTL, ["--context", CONTEXT, "-n", NAMESPACE, ...args], {
    encoding: "utf8",
    env: { ...process.env, KUBECONFIG },
    maxBuffer: 16 << 20,
    stdio: ["pipe", "pipe", "pipe"],
    ...options,
  });
}

export function succeeds(args) {
  try {
    kubectl(args);
    return true;
  } catch {
    return false;
  }
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function eventually(what, attempt, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const value = await attempt();
      if (value !== false) return value;
    } catch (error) {
      if (Date.now() > deadline) throw new Error(`${what}: ${error.message}`);
    }
    if (Date.now() > deadline) throw new Error(`${what}: timed out`);
    await sleep(2000);
  }
}

let authority;
function ca() {
  authority ??= kubectl(["exec", "deploy/caddy", "--", "cat", "/data/caddy/pki/authorities/local/root.crt"]);
  return authority;
}

export function request(service, requestPath, { method = "GET", body, token } = {}) {
  const host = `${service}.localhost`;
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const headers = { host };
  if (payload !== undefined) {
    headers["content-type"] = "application/json";
    headers["content-length"] = Buffer.byteLength(payload);
  }
  if (token) headers.authorization = `Bearer ${token}`;
  return new Promise((resolve, reject) => {
    const req = https.request(
      { host: "127.0.0.1", port: HTTPS_PORT, servername: host, ca: ca(), method, path: requestPath, headers, timeout: 15_000 },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode, text }));
      },
    );
    req.on("timeout", () => req.destroy(new Error("request timed out")));
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

export async function rpc(service, method, body, token) {
  const name = `${service[0].toUpperCase()}${service.slice(1)}Service`;
  const { status, text } = await request(service, `/${service}.v1.${name}/${method}`, { method: "POST", body, token });
  if (status !== 200) throw new Error(`${service}.${method} answered ${status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}
