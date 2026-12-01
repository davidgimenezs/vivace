// Frame-count math for the encoding pipeline.
//
// This module isolates the single piece of pure arithmetic the encoder relies
// on: converting a Scene's total duration (in seconds) and an Output_Format
// frame rate (frames per second) into the number of frames to encode. It is a
// pure function with no I/O, so it can be exhaustively property-tested
// independently of FFmpeg or the renderer.
//
// See design.md "Encoding Pipeline": frame count = round(totalDuration × fps).

/**
 * The number of frames to encode for a Scene of the given duration at the given
 * frame rate.
 *
 * The encoded video's duration in frames equals the total Scene duration
 * multiplied by the Output_Format frame rate, rounded to the nearest whole
 * frame. (Requirement 11.3)
 *
 * @param duration total Scene duration in seconds (>= 0)
 * @param fps the Output_Format frame rate in frames per second (> 0)
 * @returns the frame count, `round(duration × fps)`
 */
export function frameCount(duration: number, fps: number): number {
  return Math.round(duration * fps);
}
