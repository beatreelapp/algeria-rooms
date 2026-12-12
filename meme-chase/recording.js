export function connectRecording(canvas, button, download, report) {
  if (!canvas.captureStream || typeof MediaRecorder !== 'function') return;
  button.hidden = false;
  let recorder, url;
  button.addEventListener('click', () => {
    if (recorder?.state === 'recording') {
      recorder.stop();
      return;
    }
    const stream = canvas.captureStream(30);
    const chunks = [];
    download.hidden = true;
    try {
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        button.textContent = 'تسجيل';
        if (!chunks.length) return;
        if (url) URL.revokeObjectURL(url);
        const type = recorder.mimeType || chunks[0].type;
        url = URL.createObjectURL(new Blob(chunks, { type }));
        download.href = url;
        download.download = 'algerie-rooms-meme.' + (type.includes('mp4') ? 'mp4' : 'webm');
        download.hidden = false;
      };
      recorder.start();
      button.textContent = 'إيقاف التسجيل';
    } catch (error) {
      stream.getTracks().forEach(track => track.stop());
      report('تعذّر بدء تسجيل الفيديو.');
      console.warn(error);
    }
  });
  return () => { if (recorder?.state === 'recording') recorder.stop(); };
}
