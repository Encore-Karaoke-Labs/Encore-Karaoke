import fs from "node:fs/promises";
import { BasicMIDI } from "spessasynth_core";

export interface RmiPicture {
  mimeType: string;
  data: Buffer;
}

export interface RmiMetadata {
  title?: string;
  artist?: string;
  picture?: RmiPicture;
}

const MAX_PICTURE_BYTES = 4 * 1024 * 1024;

function sniffImageMime(bytes: Uint8Array): string | undefined {
  if (bytes.length < 4) return undefined;

  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return "image/gif";
  }
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return "image/bmp";
  }
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) {
    return "image/x-icon";
  }
  if (
    bytes.length > 12 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return undefined;
}

function toArrayBuffer(buffer: Buffer): ArrayBuffer {
  return buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
}

/**
 * Parses an RMID buffer using SpessaSynth.
 */
export function parseRmiMetadata(buffer: ArrayBuffer): RmiMetadata {
  const metadata: RmiMetadata = {};

  let midi: BasicMIDI;
  try {
    midi = BasicMIDI.fromArrayBuffer(buffer);
  } catch {
    return metadata;
  }

  const title = midi.getRMIDInfo("name");
  if (title) metadata.title = title;
  const artist = midi.getRMIDInfo("artist");
  if (artist) metadata.artist = artist;

  const picture = midi.getRMIDInfo("picture");
  if (picture) {
    const data = Buffer.from(picture);
    if (data.length > 16 && data.length <= MAX_PICTURE_BYTES) {
      metadata.picture = {
        mimeType: sniffImageMime(data) ?? "image/jpeg",
        data,
      };
    }
  }

  return metadata;
}

export async function readRmiMetadata(filePath: string): Promise<RmiMetadata> {
  const buffer = await fs.readFile(filePath);
  return parseRmiMetadata(toArrayBuffer(buffer));
}
