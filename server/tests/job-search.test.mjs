import assert from "node:assert/strict";
import test from "node:test";
import { findJobs } from "../job-search.js";

test("job search uses Remote OK only when Google Jobs cannot run", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.SERPAPI_API_KEY;
  const profile = { skills: "React" };
  const calls = [];
  let googleStatus = 200;
  let remoteStatus = 503;
  process.env.SERPAPI_API_KEY = "test-key";
  globalThis.fetch = async url => {
    const host = new URL(url).hostname;
    calls.push(host);
    if (host === "serpapi.com") {
      return { ok: googleStatus === 200, status: googleStatus, json: async () => ({ jobs_results: [] }) };
    }
    assert.equal(host, "remoteok.com");
    return {
      ok: remoteStatus === 200,
      status: remoteStatus,
      json: async () => [{
        id: "react-intern", position: "React Intern", location: "Worldwide",
        url: "https://remoteok.com/remote-jobs/react-intern",
        tags: ["react"]
      }]
    };
  };
  try {
    const primary = await findJobs(profile, "React Intern", "Karachi, Pakistan");
    assert.equal(primary.source, "Google Jobs via SerpApi");
    assert.equal(primary.fallbackReason, undefined);
    assert.deepEqual(calls.splice(0), ["serpapi.com"]);

    googleStatus = 401;
    await assert.rejects(findJobs(profile), /SerpApi returned HTTP 401/);
    assert.deepEqual(calls.splice(0), ["serpapi.com"]);

    googleStatus = 429;
    await assert.rejects(findJobs(profile), /Remote OK is also unavailable/);
    assert.deepEqual(calls.splice(0), ["serpapi.com", "remoteok.com"]);

    remoteStatus = 200;
    const remote = await findJobs(profile, "React Intern", "Karachi, Pakistan");
    assert.equal(remote.source, "Remote OK");
    assert.match(remote.fallbackReason, /search limit/);
    assert.equal(remote.jobs[0].id, "react-intern");
    assert.deepEqual(calls.splice(0), ["serpapi.com", "remoteok.com"]);

    delete process.env.SERPAPI_API_KEY;
    const noKey = await findJobs(profile);
    assert.equal(noKey.source, "Remote OK");
    assert.match(noKey.fallbackReason, /key is not configured/);
    assert.deepEqual(calls, []);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.SERPAPI_API_KEY;
    else process.env.SERPAPI_API_KEY = originalKey;
  }
});
