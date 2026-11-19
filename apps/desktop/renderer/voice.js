const start = document.querySelector("#start"),
  end = document.querySelector("#end"),
  state = document.querySelector("#state");
let stream,
  context,
  countdown,
  stopped = false;
function release() {
  stopped = true;
  clearInterval(countdown);
  for (const track of stream?.getTracks() ?? []) track.stop();
  stream = null;
  if (context) void context.close().catch(() => {});
  context = null;
}
function finish() {
  release();
  void window.voice.close();
}
end.onclick = finish;
window.addEventListener("pagehide", release);
start.onclick = async () => {
  start.disabled = true;
  try {
    const ticket = await window.voice.prepare();
    if (stopped) return;
    if (!ticket || !(await window.voice.confirm(ticket)))
      throw Error("permission");
    if (stopped) return;
    end.textContent = "停止并丢弃";
    state.textContent = "正在打开麦克风…";
    const deadline = performance.now() + 60000;
    const acquired = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1 },
      video: false,
    });
    if (stopped) {
      for (const track of acquired.getTracks()) track.stop();
      return;
    }
    stream = acquired;
    for (const track of stream.getTracks())
      track.addEventListener("ended", finish, { once: true });
    context = new AudioContext({ sampleRate: 16000 });
    await context.audioWorklet.addModule("voice-pcm.js");
    if (stopped) return;
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, "voice-pcm", {
      numberOfOutputs: 0,
    });
    node.onprocessorerror = finish;
    node.port.onmessage = ({ data }) => {
      if (data instanceof Int16Array && !stopped) {
        release();
        state.textContent = "正在本地转写…";
        window.voice
          .transcribe(data)
          .then((result) => {
            state.textContent =
              result?.error ||
              (result?.text
                ? "请核对文字，放入输入框后仍需手动发送。"
                : "未识别到语音。");
            if (!result?.text) return;
            const preview = document.querySelector("#preview");
            preview.hidden = false;
            const input = preview.querySelector("textarea");
            input.value = result.text;
            const draft = document.querySelector("#draft");
            draft.hidden = false;
            draft.onclick = () => window.voice.draft(input.value);
          })
          .catch(() => {
            state.textContent = "本地转写失败";
          });
        return;
      }
      if (data !== "started" || stopped) return;
      const convert = document.querySelector("#convert");
      convert.hidden = false;
      convert.onclick = () => {
        convert.hidden = true;
        node.port.postMessage("finish");
      };
      countdown = setInterval(tick, 250);
      tick();
    };
    source.connect(node);
    await context.resume();
    if (stopped) return;
    function tick() {
      const seconds = Math.ceil((deadline - performance.now()) / 1000);
      if (seconds <= 0) finish();
      else state.textContent = "● 正在录音 · 剩余 " + seconds + " 秒";
    }
  } catch (error) {
    if (stopped) return;
    release();
    end.textContent = "关闭";
    state.textContent =
      error.message === "permission" || error.name === "NotAllowedError"
        ? "未获麦克风权限。请检查系统麦克风隐私设置后重新打开。"
        : "无法录音。请检查输入设备，关闭后重试。";
  }
};
