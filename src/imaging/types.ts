/** Minimal ImageData shape so pixel ops work on real ImageData, worker buffers and plain test objects. */
export interface ImageDataLike {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
