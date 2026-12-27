"""Local, user-initiated transcription. No model lookup or network access."""
import argparse
import subprocess
from pathlib import Path

import numpy as np
import sherpa_onnx as so


def stamp(samples):
    seconds, ms = divmod(samples // 16, 1000)
    minutes, seconds = divmod(seconds, 60)
    hours, minutes = divmod(minutes, 60)
    return f'{hours:02}:{minutes:02}:{seconds:02},{ms:03}'


def transcribe(source, models, max_seconds=None):
    vad_config = so.VadModelConfig()
    vad_config.silero_vad.model = str(models / "silero_vad.onnx")
    vad_config.silero_vad.min_silence_duration = .4
    vad_config.silero_vad.max_speech_duration = 16
    vad_config.sample_rate = 16000
    detector = so.VoiceActivityDetector(vad_config, buffer_size_in_seconds=60)
    recognizer = so.OfflineRecognizer.from_sense_voice(
        model=str(models / "model.int8.onnx"), tokens=str(models / "tokens.txt"),
        num_threads=2, use_itn=True)
    result = []
    # Only standalone media containers are accepted, never playlists or nested inputs.
    allowed = 'wav,mp3,aac,flac,ogg,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,aiff,opus'
    decoded = 0
    command = ['ffmpeg', '-nostdin', '-v', 'error', '-protocol_whitelist', 'file',
               '-format_whitelist', allowed, '-threads', '2', '-i', str(source.resolve()), '-map', '0:a:0', '-ar', '16000', '-ac', '1', '-f', 'f32le', '-']
    with subprocess.Popen(command, stdout=subprocess.PIPE) as proc:
        while True:
            chunk = proc.stdout.read(512 * 4)
            if chunk:
                decoded += len(chunk) // 4
                if max_seconds and decoded > 16000 * max_seconds:
                    proc.kill()
                    raise SystemExit('音轨时长超过本机限制')
                detector.accept_waveform(np.frombuffer(chunk, dtype=np.float32))
            else:
                detector.flush()
            while not detector.empty():
                segment = detector.front
                samples = segment.samples
                start = segment.start
                detector.pop()
                stream = recognizer.create_stream()
                stream.accept_waveform(16000, samples)
                recognizer.decode_stream(stream)
                text = stream.result.text.strip()
                if text:
                    result.append(f'{len(result)+1}\n{stamp(start)} --> {stamp(start+len(samples))}\n{text}\n')
            if not chunk:
                break
        if proc.wait():
            raise SystemExit('音轨解码失败')
    if not result:
        raise SystemExit('没有识别到语音')
    return '\n'.join(result)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('media', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--models', required=True, type=Path)
    parser.add_argument('--max-seconds', type=int)
    args = parser.parse_args()
    if not args.media.is_file() or args.output.exists():
        parser.error('需提供本地文件及未占用的输出路径')
    captions = transcribe(args.media, args.models, args.max_seconds)
    with args.output.open('x', encoding='utf8') as output:
        output.write(captions)
