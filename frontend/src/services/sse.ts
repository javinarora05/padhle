/**
 * Incremental Server-Sent Events parser (https://html.spec.whatwg.org/#event-stream-interpretation).
 *
 * Feed it decoded text chunks as they arrive; events split across chunks, several events in one
 * chunk, CRLF/CR/LF line endings, multi-line `data:` fields and `:` comments are all handled.
 */
export interface SSEEvent {
  event: string
  data: string
}

export function createSSEParser(onEvent: (evt: SSEEvent) => void) {
  let buffer = ''
  let eventName = ''
  let dataLines: string[] = []

  const dispatch = () => {
    if (dataLines.length > 0) {
      onEvent({ event: eventName || 'message', data: dataLines.join('\n') })
    }
    eventName = ''
    dataLines = []
  }

  const processLine = (line: string) => {
    if (line === '') {
      dispatch()
      return
    }
    if (line.startsWith(':')) return // comment / keep-alive
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') eventName = value
    else if (field === 'data') dataLines.push(value)
    // `id` and `retry` are irrelevant for a one-shot POST stream.
  }

  return {
    push(chunk: string) {
      buffer += chunk
      // A trailing '\r' might be the first half of '\r\n': keep it until the next chunk.
      let match: RegExpExecArray | null
      const lineEnd = /\r\n|\r(?!$)|\n/g
      let consumed = 0
      while ((match = lineEnd.exec(buffer)) !== null) {
        processLine(buffer.slice(consumed, match.index))
        consumed = match.index + match[0].length
      }
      buffer = buffer.slice(consumed)
    },
    /** Call once the stream has ended to flush a final event lacking a trailing blank line. */
    flush() {
      if (buffer.endsWith('\r')) buffer = buffer.slice(0, -1)
      if (buffer) processLine(buffer)
      buffer = ''
      dispatch()
    },
  }
}
