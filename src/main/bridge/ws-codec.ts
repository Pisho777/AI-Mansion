/**
 * Minimal RFC-6455 WebSocket Codec — AI MANSION
 * Provides frame encoding/decoding over Node TCP sockets without external WS dependencies.
 */

import { createHash } from 'node:crypto';

export const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export const WS_OPCODE = {
  CONTINUATION: 0x0,
  TEXT: 0x1,
  BINARY: 0x2,
  CLOSE: 0x8,
  PING: 0x9,
  PONG: 0xa,
} as const;

export interface DecodedWebSocketFrame {
  fin: boolean;
  opcode: number;
  payload: Buffer;
}

export function computeWebSocketAccept(secWebSocketKey: string): string {
  return createHash('sha1').update(`${secWebSocketKey}${WS_GUID}`, 'utf8').digest('base64');
}

export function encodeWebSocketFrame(opcode: number, payload: Buffer): Buffer {
  const length = payload.length;
  let header: Buffer;

  if (length < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }

  return Buffer.concat([header, payload]);
}

export function encodeTextFrame(text: string): Buffer {
  return encodeWebSocketFrame(WS_OPCODE.TEXT, Buffer.from(text, 'utf8'));
}

export function encodePingFrame(payload: Buffer = Buffer.alloc(0)): Buffer {
  return encodeWebSocketFrame(WS_OPCODE.PING, payload);
}

export function encodePongFrame(payload: Buffer = Buffer.alloc(0)): Buffer {
  return encodeWebSocketFrame(WS_OPCODE.PONG, payload);
}

export function encodeCloseFrame(code = 1000, reason = ''): Buffer {
  const reasonBuf = Buffer.from(reason, 'utf8');
  const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
  payload.writeUInt16BE(code, 0);
  reasonBuf.copy(payload, 2);
  return encodeWebSocketFrame(WS_OPCODE.CLOSE, payload);
}

export class WebSocketFrameDecoder {
  private buffer: Buffer = Buffer.alloc(0);
  private fragmentOpcode: number | null = null;
  private fragments: Buffer[] = [];
  private readonly maxMessageBytes: number;

  constructor(maxMessageBytes = 262_144) {
    this.maxMessageBytes = maxMessageBytes;
  }

  push(chunk: Buffer): DecodedWebSocketFrame[] {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    const frames: DecodedWebSocketFrame[] = [];

    while (this.buffer.length >= 2) {
      const firstByte = this.buffer[0];
      const secondByte = this.buffer[1];
      if (firstByte === undefined || secondByte === undefined) {
        break;
      }

      const fin = (firstByte & 0x80) !== 0;
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLength = secondByte & 0x7f;
      let offset = 2;

      if (payloadLength === 126) {
        if (this.buffer.length < offset + 2) {
          break;
        }
        payloadLength = this.buffer.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLength === 127) {
        if (this.buffer.length < offset + 8) {
          break;
        }
        const rawLen = this.buffer.readBigUInt64BE(offset);
        if (rawLen > BigInt(this.maxMessageBytes)) {
          throw new Error(`WebSocket frame exceeds max length (${this.maxMessageBytes} bytes)`);
        }
        payloadLength = Number(rawLen);
        offset += 8;
      }

      if (payloadLength > this.maxMessageBytes) {
        throw new Error(`WebSocket frame exceeds max length (${this.maxMessageBytes} bytes)`);
      }

      const maskLength = masked ? 4 : 0;
      const totalFrameSize = offset + maskLength + payloadLength;
      if (this.buffer.length < totalFrameSize) {
        break;
      }

      let payload = Buffer.allocUnsafe(payloadLength);
      if (masked) {
        const maskKey = this.buffer.subarray(offset, offset + 4);
        const encoded = this.buffer.subarray(offset + 4, totalFrameSize);
        for (let i = 0; i < payloadLength; i++) {
          const encByte = encoded[i] ?? 0;
          const maskByte = maskKey[i % 4] ?? 0;
          payload[i] = encByte ^ maskByte;
        }
      } else {
        payload = Buffer.from(this.buffer.subarray(offset, totalFrameSize));
      }

      this.buffer = this.buffer.subarray(totalFrameSize);

      // Control frames may be interleaved cleanly between data fragments
      if (opcode >= 0x8) {
        frames.push({ fin, opcode, payload });
        continue;
      }

      if (!fin) {
        if (this.fragmentOpcode === null && opcode !== WS_OPCODE.CONTINUATION) {
          this.fragmentOpcode = opcode;
        }
        this.fragments.push(payload);
        const accumulated = this.fragments.reduce((sum, buf) => sum + buf.length, 0);
        if (accumulated > this.maxMessageBytes) {
          throw new Error(`Fragmented WebSocket message exceeds ${this.maxMessageBytes} bytes`);
        }
        continue;
      }

      if (opcode === WS_OPCODE.CONTINUATION && this.fragmentOpcode !== null) {
        this.fragments.push(payload);
        const combined = Buffer.concat(this.fragments);
        if (combined.length > this.maxMessageBytes) {
          throw new Error(`Fragmented WebSocket message exceeds ${this.maxMessageBytes} bytes`);
        }
        frames.push({
          fin: true,
          opcode: this.fragmentOpcode,
          payload: combined,
        });
        this.fragmentOpcode = null;
        this.fragments = [];
      } else {
        frames.push({ fin: true, opcode, payload });
      }
    }

    return frames;
  }
}
