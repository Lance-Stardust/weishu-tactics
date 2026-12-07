(() => {
  'use strict';

  const sampleDelay = 650;
  const startupTimeout = 9000;
  const fingerprintWidth = 80;
  const fingerprintHeight = 45;
  const recentFrameLimit = 10;
  const waitMessage = '请打开游戏内的禁用列表，停住画面等待识别。';

  function isSupported() {
    return window.isSecureContext && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  }

  function hasFrame(video) {
    return video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
  }

  function waitForFirstFrame(session) {
    const { video } = session;
    return new Promise(resolve => {
      let playing = false;
      function checkFrame() {
        if (playing && hasFrame(video)) finish('ready');
      }
      function finish(status) {
        if (session.finishStartup !== finish) return;
        session.finishStartup = null;
        clearTimeout(timer);
        video.removeEventListener('loadeddata', checkFrame);
        resolve(status);
      }
      const timer = setTimeout(() => finish('timeout'), startupTimeout);
      session.finishStartup = finish;
      video.addEventListener('loadeddata', checkFrame);
      video.play().then(() => {
        playing = true;
        checkFrame();
      }, () => finish('failed'));
    });
  }

  function sameFrame(a, b) {
    if (!a || !b || a.width !== b.width || a.height !== b.height) return false;
    let changed = 0;
    for (let i = 0; i < a.pixels.length; i += 4) {
      const difference = Math.abs(a.pixels[i] - b.pixels[i]) + Math.abs(a.pixels[i + 1] - b.pixels[i + 1]) + Math.abs(a.pixels[i + 2] - b.pixels[i + 2]);
      if (difference > 45 && ++changed > 18) return false;
    }
    return true;
  }

  function fingerprint(video, context) {
    context.drawImage(video, 0, 0, fingerprintWidth, fingerprintHeight);
    return {
      width: video.videoWidth,
      height: video.videoHeight,
      pixels: context.getImageData(0, 0, fingerprintWidth, fingerprintHeight).data,
    };
  }

  function frameBlob(video, canvas, context) {
    const scale = Math.min(1, 2000 / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.round(video.videoWidth * scale);
    const height = Math.round(video.videoHeight * scale);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    context.drawImage(video, 0, 0, width, height);
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }

  function confirmedIds(result) {
    return result.matches.filter(item => item.verified).map(item => item.id).sort();
  }

  function uncertainKey(item) {
    return JSON.stringify([item.row, item.column, item.group, item.tier, item.candidates.map(candidate => candidate.id).sort()]);
  }

  function agreement(previous, next) {
    if (!previous || previous.scanned !== next.scanned) return null;
    const before = confirmedIds(previous);
    const after = confirmedIds(next);
    if (before.length !== after.length || before.some((id, index) => id !== after[index])) return null;
    const previousUncertain = new Set(previous.uncertain.map(uncertainKey));
    return {
      ...next,
      matches: next.matches.filter(item => item.verified),
      uncertain: next.uncertain.filter(item => previousUncertain.has(uncertainKey(item))),
    };
  }

  function create({ recognize, onResult, onState }) {
    let active = null;
    let pickerPending = false;
    let state = 'idle';
    let message = '';

    function publish(nextState, nextMessage) {
      if (state === nextState && message === nextMessage) return;
      state = nextState;
      message = nextMessage;
      onState?.({ state, message });
    }

    function end(session, nextState, nextMessage) {
      if (active !== session) return;
      active = null;
      clearTimeout(session.timer);
      session.finishStartup?.('stopped');
      session.stream?.getTracks().forEach(track => track.stop());
      session.video?.pause();
      if (session.video) session.video.srcObject = null;
      if (session.canvas) session.canvas.width = 0;
      publish(nextState, nextMessage);
    }

    function resetCandidate(session, anchor = null) {
      session.anchor = anchor;
      session.previous = null;
      session.attempts = 0;
    }

    function settle(session, frame, signature) {
      session.recent.push({ frame, signature });
      if (session.recent.length > recentFrameLimit) session.recent.shift();
      resetCandidate(session);
    }

    async function sample(session) {
      if (active !== session) return;
      try {
        const { video, thumbnail, canvas, context } = session;
        if (!hasFrame(video)) return;
        const frame = fingerprint(video, thumbnail);
        if (session.recent.some(previous => sameFrame(previous.frame, frame))) {
          resetCandidate(session);
          return;
        }
        if (!sameFrame(session.anchor, frame)) {
          resetCandidate(session, frame);
          return;
        }

        const version = session.version;
        publish('scanning', '正在核对窗口里的禁用头像…');
        const blob = await frameBlob(video, canvas, context);
        if (active !== session || version !== session.version) return;
        const result = blob ? await recognize(blob) : null;
        if (active !== session || version !== session.version) return;
        if (!sameFrame(frame, fingerprint(video, thumbnail))) {
          resetCandidate(session);
          publish('waiting', waitMessage);
          return;
        }

        // The recognizer verifies repeated red markers and card spacing. Require a
        // confirmed portrait too before treating the shared window as a ban list.
        if (!result || result.reason || result.scanned < 2 || !confirmedIds(result).length) {
          settle(session, frame);
          publish('waiting', waitMessage);
          return;
        }
        const agreed = agreement(session.previous, result);
        if (agreed) {
          const signature = JSON.stringify([confirmedIds(agreed), agreed.uncertain.map(uncertainKey).sort()]);
          const seen = session.recent.some(previous => previous.signature === signature);
          settle(session, frame, signature);
          publish('review', '已找到禁用候选。可滚动游戏列表继续识别，确认后再录入。');
          if (!seen && active === session && version === session.version) onResult(agreed);
          return;
        }
        session.previous = result;
        session.attempts += 1;
        if (session.attempts >= 3) {
          settle(session, frame);
          publish('waiting', '两次识别结果有差异，请停稳画面后重扫，或上传截图。');
        }
      } catch {
        end(session, 'error', '无法读取共享窗口画面，请重新选窗或上传截图。');
      } finally {
        if (active === session) session.timer = setTimeout(() => sample(session), sampleDelay);
      }
    }

    async function start() {
      if (active || pickerPending) return false;
      if (!isSupported()) {
        publish('error', '请用桌面版 Chrome 或 Edge 打开安全网页，或上传截图。');
        return false;
      }

      const session = { recent: [], anchor: null, previous: null, attempts: 0, version: 0 };
      active = session;
      publish('requesting', '请在浏览器的共享面板选择游戏窗口。');
      let stream;
      try {
        pickerPending = true;
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { displaySurface: 'window', frameRate: { ideal: 3, max: 6 } },
          audio: false,
          monitorTypeSurfaces: 'exclude',
          selfBrowserSurface: 'exclude',
          surfaceSwitching: 'exclude',
        });
      } catch (error) {
        const cancelled = error.name === 'NotAllowedError' || error.name === 'AbortError';
        end(session, cancelled ? 'idle' : 'error', cancelled ? '窗口共享已取消。' : '无法打开窗口共享，请重新选窗或上传截图。');
        return false;
      } finally {
        pickerPending = false;
      }

      if (active !== session) {
        stream.getTracks().forEach(track => track.stop());
        return false;
      }
      session.stream = stream;
      const track = stream.getVideoTracks()[0];
      const surface = track?.getSettings().displaySurface;
      if (!track || track.readyState === 'ended') {
        end(session, 'error', '没有可读取的窗口画面，请重新选窗。');
        return false;
      }
      if (surface && surface !== 'window') {
        end(session, 'error', '请选择「窗口」里的游戏窗口。');
        return false;
      }
      track.addEventListener('ended', () => end(session, 'idle', '窗口共享已结束。'), { once: true });

      let readiness;
      try {
        const video = session.video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        const thumbnail = document.createElement('canvas');
        thumbnail.width = fingerprintWidth;
        thumbnail.height = fingerprintHeight;
        session.thumbnail = thumbnail.getContext('2d', { willReadFrequently: true });
        session.canvas = document.createElement('canvas');
        session.context = session.canvas.getContext('2d');
        publish('waiting', waitMessage);
        if (active !== session) return false;
        readiness = await waitForFirstFrame(session);
      } catch {
        end(session, 'error', '无法读取共享窗口画面，请重新选窗或上传截图。');
        return false;
      }
      if (active !== session) return false;
      if (readiness !== 'ready') {
        const hint = readiness === 'timeout'
          ? '一直没有收到窗口画面。请确认游戏窗口未最小化，再重新选窗或上传截图。'
          : '无法播放共享窗口画面，请重新选窗或上传截图。';
        end(session, 'error', hint);
        return false;
      }
      void sample(session);
      return true;
    }

    function stop() {
      if (active) end(active, 'idle', '窗口识别已停止。');
    }

    function rescan() {
      if (!active?.video) return false;
      active.version += 1;
      active.recent.length = 0;
      resetCandidate(active);
      publish('waiting', waitMessage);
      return true;
    }

    return { start, stop, rescan };
  }

  window.SG_BAN_CAPTURE = { create, isSupported };
})();
