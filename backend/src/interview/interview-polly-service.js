const {
  PollyClient,
  SynthesizeSpeechCommand,
} = require("@aws-sdk/client-polly");

const { fromIni } = require("@aws-sdk/credential-providers");

let client = null;

function getClient() {
  if (!client) {
    const config = {
      region: process.env.AWS_REGION || "us-west-2",
      maxAttempts: 2,
    };

    if (process.env.AWS_PROFILE) {
      config.credentials = fromIni({
        profile: process.env.AWS_PROFILE,
      });
    }

    client = new PollyClient(config);
  }

  return client;
}

async function synthesizeInterviewerSpeech(text) {
  if (
    typeof text !== "string" ||
    !text.trim() ||
    text.length > 3000
  ) {
    throw new Error("Invalid interviewer speech text");
  }

  const response = await getClient().send(
    new SynthesizeSpeechCommand({
      Engine: "neural",
      VoiceId: "Amy",
      LanguageCode: "en-GB",
      OutputFormat: "mp3",
      SampleRate: "24000",
      TextType: "text",
      Text: text.trim(),
    }),
    {
      abortSignal: AbortSignal.timeout(15000),
    }
  );

  if (!response.AudioStream) {
    throw new Error("Polly returned no audio");
  }

  return Buffer.from(
    await response.AudioStream.transformToByteArray()
  );
}

module.exports = {
  synthesizeInterviewerSpeech,
};
