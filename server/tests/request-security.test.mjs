import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { requestSecurity } from "../request-security.js";
import { identifyCv } from "../cv-upload.js";

const extensionId = "a".repeat(32);
const testToken = "t".repeat(32);
const client = {"x-applymate-client":"extension"};

function check(handler, headers) {
  const res = Object.assign(new EventEmitter(), {
    statusCode: 200,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    set(name, value) { this.headers[name] = value; },
    json() {}
  });
  let passed = false;
  handler({get:name => headers[name.toLowerCase()]}, res, () => { passed = true; });
  return {res, passed};
}

test("local backend accepts its own host and rejects ordinary website origins", () => {
  const {protect} = requestSecurity({host:"localhost"});
  assert.equal(check(protect, {host:"localhost:8787", origin:`chrome-extension://${extensionId}`}).passed, true);
  assert.equal(check(protect, {host:"localhost:8787", origin:"https://example.com"}).res.statusCode, 403);
  assert.equal(check(protect, {host:"example.com:8787"}).res.statusCode, 403);
});

test("a network backend requires a bound extension ID and access token", () => {
  assert.throws(() => requestSecurity({host:"0.0.0.0"}), /requires/);
  const {protect, protectApi} = requestSecurity({host:"0.0.0.0", extensionId, token:testToken});
  assert.equal(check(protect, {host:"example.com", origin:`chrome-extension://${"b".repeat(32)}`}).res.statusCode, 403);
  assert.equal(check(protectApi, client).res.statusCode, 401);
  const result = check(protectApi, {...client, authorization:`Bearer ${testToken}`});
  assert.equal(result.passed, true);
  assert.equal(result.res.headers["Cache-Control"], "no-store");
  result.res.emit("finish");
});

test("the API requires the client header and bounds concurrent requests", () => {
  const {protectApi} = requestSecurity({host:"localhost", concurrency:1});
  assert.equal(check(protectApi, {}).res.statusCode, 403);
  const first = check(protectApi, client);
  assert.equal(first.passed, true);
  assert.equal(check(protectApi, client).res.statusCode, 429);
  first.res.emit("finish");
  first.res.emit("close");
  assert.equal(check(protectApi, client).passed, true);
});

test("the CV upload validates file type from contents and extension", () => {
  const pdfHeader = Buffer.from("%PDF-1.7");
  assert.equal(identifyCv(pdfHeader, "resume.pdf"), "pdf");
  assert.equal(identifyCv(pdfHeader, "resume.docx"), null);
  assert.equal(identifyCv(Buffer.from("plain text"), "resume.pdf"), null);
  assert.equal(identifyCv(Buffer.alloc(100), "resume.docx"), null);
});
