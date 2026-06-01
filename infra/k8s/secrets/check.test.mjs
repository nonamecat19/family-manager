import assert from "node:assert/strict";
import test from "node:test";

import { findings } from "./check.mjs";

const secret = (value, extra = "") =>
  `apiVersion: v1\nkind: Secret\nmetadata:\n  name: x\nstringData:\n  KEY: ${value}\n${extra}`;
const sops = "sops:\n  mac: ENC[AES256_GCM,data:abc,type:str]\n";
const cipher = "ENC[AES256_GCM,data:abc,iv:def,tag:ghi,type:str]";

test("a plain Secret is refused wherever it is", () => {
  assert.equal(findings("a/b.yaml", secret("hunter2")).length, 1);
  assert.equal(findings("a/b.yaml", secret("CHANGE_ME")).length, 1);
  assert.equal(findings("a/b.json", '{\n "kind": "Secret",\n "data": {}\n}').length, 1);
  assert.equal(findings("a/b.yaml", "kind: List\nitems:\n  - kind: Secret\n    data:\n      a: b\n").length, 1);
  assert.equal(findings("a/b.yaml", `kind: ConfigMap\n---\n${secret("x")}`).length, 1);
});

test("a template may hold placeholders only", () => {
  assert.deepEqual(findings("a.template.yaml", secret("CHANGE_ME_password")), []);
  assert.deepEqual(findings("a.template.yaml", secret('""')), []);
  assert.equal(findings("a.template.yaml", secret("hunter2")).length, 1);
  assert.equal(findings("a.template.yaml", secret("postgres://u:hunter2@db/x")).length, 1);
  assert.equal(findings("a.template.yaml", secret("|", "    hunter2\n")).length, 1);
  assert.equal(findings("a.template.yaml", "kind: Secret\nstringData: {KEY: hunter2}\n").length, 1);
});

test("an encrypted file must be encrypted in full", () => {
  assert.deepEqual(findings("a.enc.yaml", secret(cipher, sops)), []);
  assert.equal(findings("a.enc.yaml", secret("hunter2", sops)).length, 1);
  assert.equal(findings("a.enc.yaml", secret(cipher)).length, 1);
  assert.equal(findings("a.enc.yaml", secret(cipher, `data:\n  OTHER: aGk=\n${sops}`)).length, 1);
});

test("generators and key material are refused in any file", () => {
  assert.equal(findings("kustomization.yaml", "secretGenerator:\n  - name: x\n").length, 1);
  assert.equal(findings("notes.txt", `AGE-SECRET-KEY-1${"Q".repeat(58)}`).length, 1);
  assert.equal(findings("a.sh", `-----BEGIN EC ${"PRIVATE"} KEY-----\n${"M".repeat(64)}\n`).length, 1);
  assert.deepEqual(findings("a.sh", '[[ "$KEY" != AGE-SECRET-KEY-* ]]'), []);
});

test("comments, tags and inline forms do not hide a Secret", () => {
  assert.equal(findings("a.yaml", "kind: Secret # prod db\nstringData:\n  P: hunter2\n").length, 1);
  assert.equal(findings("a.yaml", "kind: !!str Secret\nstringData:\n  P: hunter2\n").length, 1);
  assert.equal(findings("a.json", '{"apiVersion":"v1","kind":"Secret","data":{}}').length, 1);
  assert.equal(findings("a.yaml", "{apiVersion: v1, kind: Secret, stringData: {P: hunter2}}").length, 1);
  assert.equal(findings("a.enc.yaml", `kind: Secret # x\nstringData:\n  B: hunter2\n${sops}`).length, 1);
});

test("other file names are checked too", () => {
  for (const file of ["a.YAML", "s.tpl", "p.yaml.example", "p.yaml~", "p.yaml.orig", "docs/x.md", "d.sh", "x.env"]) {
    assert.ok(findings(file, "kind: Secret\nstringData:\n  P: hunter2\n").length >= 1, file);
  }
  assert.deepEqual(findings("docs/x.md", "```yaml\nkind: Secret\nstringData:\n  P: CHANGE_ME\n```\nstringData: prose\n"), []);
  assert.equal(findings("o/Kustomization", "secretGenerator:\n- name: x\n").length, 1);
  assert.equal(findings("k.asc", `-----BEGIN PGP ${"PRIVATE"} KEY BLOCK-----\n\n${"A".repeat(60)}`).length, 1);
});

test("one-line forms, armor headers and commented values are caught", () => {
  const inline = '{"apiVersion":"v1","kind":"Secret","stringData":{"P":"hunter2"}}';
  for (const file of ["x.md", "d.sh", "dump.ndjson"]) assert.equal(findings(file, `${inline}\n`).length, 1, file);
  const armored = `-----BEGIN PGP ${"PRIVATE"} KEY BLOCK-----\nComment: x\nVersion: y\n\n${"A".repeat(60)}`;
  assert.equal(findings("k.asc", armored).length, 1);
  assert.equal(findings("s.template.yaml", secret("CHANGE_ME", "  # P: hunter2\n")).length, 1);
});

test("ordinary manifests pass", () => {
  assert.deepEqual(findings("d.yaml", "kind: Deployment\nspec:\n  secretName: x\n  secretRef:\n    name: y\n"), []);
});
