const state = document.querySelector("#state");
let flush,
  outside = false;
function phase(name, tip) {
  if (document.body.dataset.phase === name) return;
  document.body.dataset.phase = name;
  document.querySelector("#symbol").src = "icons/" + name + ".svg";
  document.querySelector("small").textContent = tip;
}
window.voice.onOutside((value) => (outside = value));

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
document.querySelector("#close").onclick = finish;
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") finish();
});
window.voice.onRelease(() => {
  if (flush) flush();
  else finish();
});
window.addEventListener("pagehide", release);
window.voice.onStart(async () => {
  try {
    const ticket = await window.voice.prepare();
    if (stopped) return;
    if (!ticket || !(await window.voice.confirm(ticket)))
      throw Error("permission");
    if (stopped) return;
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
        phase("loader-circle", "原始录音不上传");
        state.textContent = "正在本地转写…";
        window.voice
          .transcribe(data)
          .then((result) => {
            state.textContent =
              result?.error || (result?.sent ? "已发送" : "未发送");
          })
          .catch(() => {
            state.textContent = "本地转写失败";
          });
        return;
      }
      if (data !== "started" || stopped) return;
      flush = () => {
        for (const track of stream.getTracks()) track.stop();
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
      else {
        phase(
          outside ? "mic-off" : "mic",
          outside
            ? "移回按钮可继续录音"
            : "松开发送文字，移出后松开取消\n录音不上传",
        );
        state.textContent = outside
          ? "松开即可取消"
          : "正在录音 · 剩余 " + seconds + " 秒";
      }
    }
  } catch (error) {
    if (stopped) return;
    release();
    phase("triangle-alert", "");
    state.textContent =
      error.message === "permission" || error.name === "NotAllowedError"
        ? "未获麦克风权限。请检查系统麦克风隐私设置后重新打开。"
        : "无法录音。请检查输入设备，关闭后重试。";
  }
});
