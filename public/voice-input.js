// Mono PCM at 16 kHz, independent of the device's native audio rate.
class VoiceInput extends AudioWorkletProcessor {
  buffer = new Int16Array(640)
  index = 0
  phase = 0
  sum = 0
  count = 0
  process(inputs) {
    const samples = inputs[0]?.[0]
    if (!samples) return true
    for (const sample of samples) {
      this.sum += sample
      this.count++
      this.phase += 16000
      if (this.phase < sampleRate) continue
      this.phase -= sampleRate
      this.buffer[this.index++] = Math.round(Math.max(-1,Math.min(1,this.sum/this.count))*32767)
      this.count = this.sum = 0
      if (this.index === this.buffer.length) {
        this.port.postMessage(this.buffer)
        this.index = 0
      }
    }
    return true
  }
}
registerProcessor('voice-input',VoiceInput)
