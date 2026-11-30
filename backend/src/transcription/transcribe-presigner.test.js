const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");

const {
  createTranscribePresigner,
  URL_TTL_SECONDS,
} = require("./transcribe-presigner");

const CREDENTIALS = {
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
  sessionToken: "session/token+with=special&chars",
};
const NOW = new Date("2026-11-30T12:00:00Z");

function presigner(overrides = {}) {
  return createTranscribePresigner({
    region: "us-west-2",
    credentials: CREDENTIALS,
    now: () => NOW,
    ...overrides,
  });
}

const hmac = (key, data) => crypto.createHmac("sha256", key).update(data).digest();
const sha256Hex = (data) => crypto.createHash("sha256").update(data).digest("hex");
const escape = (value) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

// SigV4 query signing written out by hand, independent of the AWS signer.
function expectedSignature(url) {
  const params = [...url.searchParams].filter(([key]) => key !== "X-Amz-Signature");
  const canonicalQuery = params
    .map(([key, value]) => [escape(key), escape(value)])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");

  const canonicalRequest = [
    "GET",
    url.pathname,
    canonicalQuery,
    `host:${url.host}\n`,
    "host",
    sha256Hex(""),
  ].join("\n");

  const amzDate = url.searchParams.get("X-Amz-Date");
  const scope = `${amzDate.slice(0, 8)}/us-west-2/transcribe/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  let key = hmac(`AWS4${CREDENTIALS.secretAccessKey}`, amzDate.slice(0, 8));
  key = hmac(key, "us-west-2");
  key = hmac(key, "transcribe");
  key = hmac(key, "aws4_request");

  return hmac(key, stringToSign).toString("hex");
}

describe("createTranscribePresigner", () => {
  it("returns a Transcribe streaming URL with the stream settings", async () => {
    const result = await presigner().createStreamUrl();
    const url = new URL(result.url);

    assert.equal(url.protocol, "wss:");
    assert.equal(url.host, "transcribestreaming.us-west-2.amazonaws.com:8443");
    assert.equal(url.pathname, "/stream-transcription-websocket");
    assert.equal(url.searchParams.get("language-code"), "en-US");
    assert.equal(url.searchParams.get("media-encoding"), "pcm");
    assert.equal(url.searchParams.get("sample-rate"), "16000");

    assert.equal(result.languageCode, "en-US");
    assert.equal(result.mediaEncoding, "pcm");
    assert.equal(result.sampleRate, 16000);
  });

  it("signs for transcribe with a 5-minute expiry", async () => {
    const result = await presigner().createStreamUrl();
    const url = new URL(result.url);

    assert.equal(url.searchParams.get("X-Amz-Algorithm"), "AWS4-HMAC-SHA256");
    assert.equal(
      url.searchParams.get("X-Amz-Credential"),
      "AKIDEXAMPLE/20261130/us-west-2/transcribe/aws4_request",
    );
    assert.equal(url.searchParams.get("X-Amz-Date"), "20261130T120000Z");
    assert.equal(url.searchParams.get("X-Amz-Expires"), String(URL_TTL_SECONDS));
    assert.equal(url.searchParams.get("X-Amz-SignedHeaders"), "host");
    assert.equal(result.expiresAt, "2026-11-30T12:05:00.000Z");
  });

  it("includes the session token from temporary credentials, encoded safely", async () => {
    const url = new URL((await presigner().createStreamUrl()).url);

    assert.equal(url.searchParams.get("X-Amz-Security-Token"), CREDENTIALS.sessionToken);
    assert.doesNotMatch(url.search, /token\+with=special&chars/);
  });

  it("produces a valid SigV4 signature over the host with its port", async () => {
    const url = new URL((await presigner().createStreamUrl()).url);

    assert.match(url.searchParams.get("X-Amz-Signature"), /^[0-9a-f]{64}$/);
    assert.equal(url.searchParams.get("X-Amz-Signature"), expectedSignature(url));
  });

  it("never puts the secret key in the URL", async () => {
    const { url } = await presigner().createStreamUrl();

    assert.ok(!url.includes(CREDENTIALS.secretAccessKey));
    assert.ok(!url.includes(encodeURIComponent(CREDENTIALS.secretAccessKey)));
  });

  it("fails clearly when no region is configured", async () => {
    await assert.rejects(
      presigner({ region: "" }).createStreamUrl(),
      /AWS_REGION is not configured/,
    );
  });
});
