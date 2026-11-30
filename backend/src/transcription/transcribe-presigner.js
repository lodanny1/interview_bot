// Speech-to-text for spoken answers (Issue #25 follow-up). Creates short-lived
// signed WebSocket URLs for Amazon Transcribe streaming, so the browser can
// stream microphone audio straight to AWS.
//
// AWS credentials never leave the server. The browser only gets a URL that is
// valid for opening one connection within the next few minutes.
//
// Credentials work like S3 and the database: the local SSO profile when
// AWS_PROFILE is set, otherwise the default chain (on ECS, the task role, which
// needs the transcribe:StartStreamTranscriptionWebSocket permission).

const crypto = require("crypto");
const { SignatureV4 } = require("@smithy/signature-v4");
const {
  fromIni,
  fromNodeProviderChain,
} = require("@aws-sdk/credential-providers");

const SERVICE = "transcribe";
const PORT = 8443;
const PATH = "/stream-transcription-websocket";

// AWS allows at most 300 seconds. The URL only has to be valid when the
// connection opens; the stream itself can run longer.
const URL_TTL_SECONDS = 300;

// The browser converts microphone audio to this format before sending it.
const STREAM_SETTINGS = Object.freeze({
  languageCode: "en-US",
  mediaEncoding: "pcm",
  sampleRate: 16000,
});

function toBuffer(data) {
  if (typeof data === "string") return Buffer.from(data, "utf8");

  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }

  return Buffer.from(data);
}

// SHA-256 for the signer, from Node's crypto (what @smithy/hash-node does).
class NodeSha256 {
  constructor(secret) {
    this.hash =
      secret === undefined
        ? crypto.createHash("sha256")
        : crypto.createHmac("sha256", toBuffer(secret));
  }

  update(data) {
    this.hash.update(toBuffer(data));
  }

  async digest() {
    return new Uint8Array(this.hash.digest());
  }
}

// RFC 3986 encoding, the same encoding SigV4 uses for the canonical query.
function escapeUri(value) {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function defaultCredentials() {
  if (process.env.AWS_PROFILE) {
    return fromIni({ profile: process.env.AWS_PROFILE });
  }

  return fromNodeProviderChain();
}

function createTranscribePresigner({
  region = process.env.AWS_REGION,
  credentials,
  now = () => new Date(),
} = {}) {
  let signer = null;

  function getSigner() {
    if (!region) {
      throw new Error("AWS_REGION is not configured");
    }

    if (!signer) {
      signer = new SignatureV4({
        credentials: credentials ?? defaultCredentials(),
        region,
        service: SERVICE,
        sha256: NodeSha256,
      });
    }

    return signer;
  }

  // Returns { url, expiresAt, languageCode, mediaEncoding, sampleRate }.
  async function createStreamUrl() {
    const activeSigner = getSigner();
    const hostname = `transcribestreaming.${region}.amazonaws.com`;
    const signingDate = now();

    const signed = await activeSigner.presign(
      {
        method: "GET",
        protocol: "wss:",
        hostname,
        port: PORT,
        path: PATH,
        // The signed host includes the port, as the WebSocket request sends it.
        headers: { host: `${hostname}:${PORT}` },
        query: {
          "language-code": STREAM_SETTINGS.languageCode,
          "media-encoding": STREAM_SETTINGS.mediaEncoding,
          "sample-rate": String(STREAM_SETTINGS.sampleRate),
        },
      },
      { expiresIn: URL_TTL_SECONDS, signingDate },
    );

    const query = Object.keys(signed.query)
      .sort()
      .map((key) => `${escapeUri(key)}=${escapeUri(String(signed.query[key]))}`)
      .join("&");

    return {
      url: `wss://${hostname}:${PORT}${PATH}?${query}`,
      expiresAt: new Date(
        signingDate.getTime() + URL_TTL_SECONDS * 1000,
      ).toISOString(),
      ...STREAM_SETTINGS,
    };
  }

  return { createStreamUrl };
}

module.exports = {
  createTranscribePresigner,
  STREAM_SETTINGS,
  URL_TTL_SECONDS,
};
