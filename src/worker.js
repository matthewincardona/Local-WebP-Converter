function getOutputDimensions(width, height, maxWidth, maxHeight) {
  const scale = Math.min(
    1,
    maxWidth ? maxWidth / width : 1,
    maxHeight ? maxHeight / height : 1,
  );
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

self.addEventListener("message", async ({ data }) => {
  const { id, file, quality, maxWidth, maxHeight } = data;
  if (typeof OffscreenCanvas === "undefined") {
    self.postMessage({ id, fallback: true });
    return;
  }

  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const dimensions = getOutputDimensions(bitmap.width, bitmap.height, maxWidth, maxHeight);
    const canvas = new OffscreenCanvas(dimensions.width, dimensions.height);
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) throw new Error("This browser could not create an offscreen canvas context.");

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, dimensions.width, dimensions.height);
    const blob = await canvas.convertToBlob({ type: "image/webp", quality });
    if (blob.type !== "image/webp") {
      throw new Error("WebP encoding is not supported by this browser.");
    }
    self.postMessage({ id, blob });
  } catch (error) {
    self.postMessage({
      id,
      error: error instanceof Error ? error.message : "The image could not be converted.",
    });
  } finally {
    if (bitmap) bitmap.close();
  }
});
