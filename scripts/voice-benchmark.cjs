const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { transcribe } = require("../packages/modules/voice/transcribe.cjs");
function powershell(program, input) {
  const result = spawnSync(
    "powershell",
    [
      "-NoProfile",
      "-EncodedCommand",
      Buffer.from(program, "utf16le").toString("base64"),
    ],
    { input, windowsHide: true, timeout: 60000 },
  );
  if (result.status !== 0) throw Error("Windows 中文语音测试组件不可用");
  return result.stdout;
}
function distance(reference, hypothesis) {
  let row = Array.from({ length: hypothesis.length + 1 }, (_, index) => index);
  for (const char of reference) {
    const next = [row[0] + 1];
    for (let index = 0; index < hypothesis.length; index++)
      next.push(
        Math.min(
          next[index] + 1,
          row[index + 1] + 1,
          row[index] + Number(char !== hypothesis[index]),
        ),
      );
    row = next;
  }
  return row.at(-1);
}
(async () => {
  const baseline = fs.readFileSync(
    path.resolve(__dirname, "../packages/modules/voice/recognize.ps1"),
    "utf8",
  );
  const scores = [0, 0];
  let count = 0;
  for (const phrase of [
    "明天上午十点提醒我去图书馆",
    "语音转写完成以后请让我先看一遍",
    "我想把会议时间改到星期五下午三点",
    "今天天气很好",
  ]) {
    const audio = powershell(`Add-Type -AssemblyName System.Speech
    $s=New-Object System.Speech.Synthesis.SpeechSynthesizer
    $s.SelectVoice("Microsoft Huihui Desktop")
    $m=New-Object IO.MemoryStream
    $f=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,16,1)
    $s.SetOutputToAudioStream($m,$f)
    $s.Speak("${phrase}")
    $b=$m.ToArray()
    [Console]::OpenStandardOutput().Write($b,0,$b.Length)`);
    const results = [
      powershell(baseline, audio).toString("utf8"),
      await transcribe(new Int16Array(Uint8Array.from(audio).buffer)),
    ];
    console.log({ phrase, results });
    results.forEach(
      (text, index) =>
        (scores[index] += distance(phrase, text.replace(/[\s\p{P}]/gu, ""))),
    );
    count += phrase.length;
  }
  console.log({ characters: count, errors: scores });
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
