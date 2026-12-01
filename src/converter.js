let worker;
let nextRequestId = 0;
const pendingRequests = new Map();

class WorkerConversionError extends Error {}

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    worker.addEventListener("message", (event) => {
      const { id, blob, error, fallback } = event.data;
      const pending = pendingRequests.get(id);
      if (!pending) return;
      pendingRequests.delete(id);

      if (fallback) {
        pending.resolve(null);
      } else if (error) {
        pending.reject(new WorkerConversionError(error));
      } else {
        pending.resolve(blob);
      }
    });
    worker.addEventListener("error", (event) => {
      const failure = new Error(event.message || "The image conversion worker stopped unexpectedly.");
      for (const pending of pendingRequests.values()) pending.reject(failure);
      pendingRequests.clear();
      worker.terminate();
      worker = undefined;
    });
  }
  return worker;
}

function convertInWorker(file, options) {
  const activeWorker = getWorker();
  const id = ++nextRequestId;

  return new Promise((resolve, reject) => {
    pendingRequests.set(id, { resolve, reject });
    try {
      activeWorker.postMessage({ id, file, ...options });
    } catch (error) {
      pendingRequests.delete(id);
      reject(error);
    }
  });
}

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

async function convertOnMainThread(file, { quality, maxWidth, maxHeight }) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const dimensions = getOutputDimensions(bitmap.width, bitmap.height, maxWidth, maxHeight);
    const canvas = document.createElement("canvas");
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) throw new Error("This browser could not create a canvas context.");

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, dimensions.width, dimensions.height);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error("The browser could not encode this image."));
      }, "image/webp", quality);
    });
    if (blob.type !== "image/webp") {
      throw new Error("WebP encoding is not supported by this browser.");
    }
    return blob;
  } finally {
    bitmap.close();
  }
}

export async function convertToWebP(file, options) {
  try {
    const result = await convertInWorker(file, options);
    if (result) return result;
  } catch (error) {
    if (error instanceof WorkerConversionError) throw error;
    // Worker construction can fail on file:// or in restricted browsers; the canvas path remains client-side.
    if (worker) {
      worker.terminate();
      worker = undefined;
    }
    for (const pending of pendingRequests.values()) pending.reject(error);
    pendingRequests.clear();
    return convertOnMainThread(file, options);
  }
  return convertOnMainThread(file, options);
}
