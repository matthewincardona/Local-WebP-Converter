import { convertToWebP } from "./converter.js";

const acceptedExtensions = new Set(["jpg", "jpeg", "png", "gif", "bmp", "webp"]);
const maxConcurrentConversions = 3;
const items = new Map();
const fileInput = document.querySelector("#file-input");
const dropZone = document.querySelector("#drop-zone");
const qualityInput = document.querySelector("#quality");
const qualityValue = document.querySelector("#quality-value");
const bulkDimensionAxis = document.querySelector("#bulk-dimension-axis");
const bulkDimensionValue = document.querySelector("#bulk-dimension-value");
const resultsList = document.querySelector("#results-list");
const resultTemplate = document.querySelector("#result-template");
const progress = document.querySelector("#progress");
const fileCount = document.querySelector("#file-count");
const convertButton = document.querySelector("#convert-images");
const downloadZipButton = document.querySelector("#download-zip");
const notice = document.querySelector("#notice");
const installButton = document.querySelector("#install-app");
const installHelp = document.querySelector("#install-help");
const closeInstallHelp = document.querySelector("#close-install-help");
const themeToggle = document.querySelector("#theme-toggle");
const themeToggleLabel = document.querySelector("#theme-toggle-label");
let generation = 0;
let noticeTimer;
let installPrompt;
let hasConverted = false;
let settingsChanged = false;
let activeConversions = 0;
const conversionWaiters = [];

function acquireConversionSlot() {
  if (activeConversions < maxConcurrentConversions) {
    activeConversions += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => conversionWaiters.push(resolve));
}

function releaseConversionSlot() {
  const next = conversionWaiters.shift();
  if (next) next();
  else activeConversions -= 1;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unitIndex]}`;
}

function outputFilename(file) {
  const name = file.name.replace(/\.[^.]*$/, "") || file.name;
  return `${name}.webp`;
}

function uniqueOutputNames() {
  const used = new Set();
  for (const item of items.values()) {
    const desired = outputFilename(item.file);
    const dot = desired.lastIndexOf(".");
    const base = desired.slice(0, dot);
    const extension = desired.slice(dot);
    let candidate = desired;
    let suffix = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${base} (${suffix})${extension}`;
      suffix += 1;
    }
    used.add(candidate.toLowerCase());
    item.outputName = candidate;
  }
}

function showNotice(message) {
  window.clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = window.setTimeout(() => {
    notice.hidden = true;
  }, 6000);
}

function positiveDimension(input) {
    const value = input.valueAsNumber;
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
}

function getSettings(item) {
  const mode = item.row.querySelector(".item-dimension-mode").value;
  const customValue = item.row.querySelector(".item-dimension-value");
  const axis = mode === "bulk" ? bulkDimensionAxis.value : mode;
  const value = mode === "bulk" ? positiveDimension(bulkDimensionValue) : positiveDimension(customValue);
  return {
    quality: Number(qualityInput.value),
    maxWidth: axis === "width" ? value : null,
    maxHeight: axis === "height" ? value : null,
  };
}

function conversionNeeded() {
  return settingsChanged || [...items.values()].some((item) => item.status === "ready");
}

function refreshSummary() {
  const allItems = [...items.values()];
  const processingCount = allItems.filter((item) => item.status === "processing").length;
  const queuedCount = allItems.filter((item) => item.status === "queued").length;
  const completedCount = allItems.filter((item) => item.status === "done").length;
  const failedCount = allItems.filter((item) => item.status === "error").length;
  const isBusy = Boolean(processingCount || queuedCount);
  const needsConversion = conversionNeeded();

  fileCount.textContent = String(allItems.length);
  if (isBusy) {
    progress.textContent = `Processing ${completedCount + processingCount} of ${allItems.length}…`;
  } else if (!allItems.length) {
    progress.textContent = "Add images to get started.";
  } else if (needsConversion) {
    progress.textContent = hasConverted
      ? "Settings changed or images added. Re-convert to update results."
      : "Ready to convert.";
  } else {
    progress.textContent = `${completedCount} converted${failedCount ? ` · ${failedCount} failed` : ""}.`;
  }

  if (failedCount && !needsConversion) convertButton.textContent = "Retry failed images";
  else convertButton.textContent = hasConverted ? "Re-convert images" : "Convert images";
  convertButton.disabled =
    !allItems.length || isBusy || (!needsConversion && !failedCount);
  downloadZipButton.disabled = !completedCount || isBusy || needsConversion;
}

function updateRow(item) {
  const { row } = item;
  const sizes = item.outputBlob
    ? `${formatBytes(item.file.size)} original → ${formatBytes(item.outputBlob.size)} WebP`
    : `${formatBytes(item.file.size)} original`;
  row.querySelector(".file-sizes").textContent = sizes;

  const status = row.querySelector(".file-status");
  const statusText = row.querySelector(".file-status-text");
  const statusIcon = row.querySelector(".status-error-icon");
  status.dataset.state = item.status;
  if (item.status === "processing") statusText.textContent = "Converting…";
  else if (item.status === "queued") statusText.textContent = "Waiting…";
  else if (item.status === "error") statusText.textContent = `Conversion failed: ${item.error}`;
  else if (item.status === "ready") statusText.textContent = "Ready to convert.";
  else if (item.status === "done" && conversionNeeded()) statusText.textContent = "Re-convert to apply changes.";
  else if (item.status === "done") statusText.textContent = "Ready to download";
  else statusText.textContent = "";
  statusIcon.hidden = item.status !== "error";

  row.querySelector(".warning-badge").hidden = !item.outputBlob || item.outputBlob.size <= item.file.size;
  const savedBadge = row.querySelector(".saved-badge");
  savedBadge.hidden = !item.outputBlob;
  savedBadge.classList.toggle("is-warning", item.savedPercent < 0);
  if (item.outputBlob) {
    savedBadge.textContent = item.savedPercent < 0
      ? `${Math.abs(item.savedPercent).toFixed(1)}% larger`
      : `${item.savedPercent.toFixed(1)}% saved`;
  }
  row.querySelector(".button-download").disabled = item.status !== "done" || conversionNeeded();
  row.querySelector(".button-download").textContent = item.status === "done" ? "Download WebP" : "Download WebP";
  row.querySelector(".thumbnail").src = item.outputUrl || item.sourceUrl;
  refreshSummary();
}

function revokeOutput(item) {
  if (item.outputUrl) URL.revokeObjectURL(item.outputUrl);
  item.outputUrl = null;
  item.outputBlob = null;
  item.savedPercent = 0;
}

function removeItem(id) {
  const item = items.get(id);
  if (!item) return;
  URL.revokeObjectURL(item.sourceUrl);
  revokeOutput(item);
  item.row.remove();
  items.delete(id);
  if (!items.size) {
    settingsChanged = false;
    hasConverted = false;
  }
  refreshSummary();
}

async function processBatch() {
  const run = ++generation;
  const needsConversion = conversionNeeded();
  const batch = [...items.values()].filter((item) => needsConversion || item.status === "error");
  if (!batch.length) {
    settingsChanged = false;
    refreshSummary();
    return;
  }

  settingsChanged = false;
  for (const item of batch) {
    revokeOutput(item);
    item.status = "queued";
    item.error = "";
    updateRow(item);
  }

  let nextIndex = 0;
  const processNext = async () => {
    while (nextIndex < batch.length && run === generation) {
      const item = batch[nextIndex];
      nextIndex += 1;
      await acquireConversionSlot();
      if (run !== generation || !items.has(item.id)) {
        releaseConversionSlot();
        continue;
      }
      item.status = "processing";
      updateRow(item);
      try {
        const outputBlob = await convertToWebP(item.file, getSettings(item));
        if (run !== generation || !items.has(item.id)) continue;
        item.outputBlob = outputBlob;
        item.outputUrl = URL.createObjectURL(outputBlob);
        item.savedPercent = ((item.file.size - outputBlob.size) / item.file.size) * 100;
        item.status = "done";
      } catch (error) {
        if (run !== generation || !items.has(item.id)) continue;
        item.status = "error";
        item.error = error instanceof Error ? error.message : "An unexpected conversion error occurred.";
      } finally {
        releaseConversionSlot();
      }
      if (run === generation && items.has(item.id)) updateRow(item);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(maxConcurrentConversions, batch.length) }, () => processNext()),
  );
  if (run === generation) {
    if ([...items.values()].some((item) => item.status === "done")) hasConverted = true;
    refreshSummary();
  }
}

function markSettingsChanged() {
  qualityValue.value = Number(qualityInput.value).toFixed(1);
  if (items.size) settingsChanged = true;
  for (const item of items.values()) updateRow(item);
  refreshSummary();
}

function isAcceptedImage(file) {
  const extension = file.name.split(".").pop()?.toLowerCase();
  return acceptedExtensions.has(extension) && (!file.type || file.type.startsWith("image/"));
}

function addFiles(fileList) {
  const files = [...fileList];
  const validFiles = files.filter(isAcceptedImage);
  const rejectedCount = files.length - validFiles.length;
  if (rejectedCount) showNotice(`${rejectedCount} file${rejectedCount === 1 ? " was" : "s were"} skipped. Choose JPEG, PNG, GIF, BMP, or WebP images.`);
  if (!validFiles.length) return;

  for (const file of validFiles) {
    const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    const fragment = resultTemplate.content.cloneNode(true);
    const row = fragment.querySelector(".result-row");
    const item = {
      id,
      file,
      row,
      sourceUrl: URL.createObjectURL(file),
      outputUrl: null,
      outputBlob: null,
      outputName: "",
      savedPercent: 0,
      status: "ready",
      error: "",
    };

    row.querySelector(".filename").textContent = file.name;
    const thumbnail = row.querySelector(".thumbnail");
    thumbnail.addEventListener("load", () => {
      row.querySelector(".file-dimensions").textContent =
        `${thumbnail.naturalWidth} × ${thumbnail.naturalHeight} px`;
    });
    thumbnail.src = item.sourceUrl;
    row.querySelector(".button-remove").setAttribute("aria-label", `Remove ${file.name}`);
    const dimensionMode = row.querySelector(".item-dimension-mode");
    const dimensionValue = row.querySelector(".item-dimension-value");
    dimensionMode.setAttribute("aria-label", `Resize setting for ${file.name}`);
    dimensionValue.setAttribute("aria-label", `Custom maximum dimension in pixels for ${file.name}`);
    dimensionMode.addEventListener("change", () => {
      dimensionValue.disabled = dimensionMode.value === "bulk";
      if (dimensionMode.value !== "bulk") dimensionValue.focus();
      markSettingsChanged();
    });
    dimensionValue.addEventListener("input", markSettingsChanged);
    row.querySelector(".button-download").addEventListener("click", () => {
      const link = document.createElement("a");
      link.href = item.outputUrl;
      link.download = item.outputName;
      link.click();
    });
    row.querySelector(".button-remove").addEventListener("click", () => removeItem(id));
    items.set(id, item);
    resultsList.append(row);
    updateRow(item);
  }

  uniqueOutputNames();
  refreshSummary();
}

dropZone.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  addFiles(fileInput.files);
  fileInput.value = "";
});
dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropZone.classList.add("is-dragging");
});
dropZone.addEventListener("dragleave", (event) => {
  if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove("is-dragging");
});
dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("is-dragging");
  if (event.dataTransfer?.files) addFiles(event.dataTransfer.files);
});

qualityInput.addEventListener("input", markSettingsChanged);
bulkDimensionAxis.addEventListener("change", markSettingsChanged);
bulkDimensionValue.addEventListener("input", markSettingsChanged);

convertButton.addEventListener("click", processBatch);

downloadZipButton.addEventListener("click", async () => {
  const converted = [...items.values()].filter((item) => item.status === "done" && item.outputBlob);
  if (!converted.length) return;
  if (!window.JSZip) {
    showNotice("ZIP support could not be loaded. Check your connection and try again.");
    return;
  }

  downloadZipButton.disabled = true;
  progress.textContent = "Preparing ZIP…";
  try {
    const zip = new window.JSZip();
    for (const item of converted) zip.file(item.outputName, item.outputBlob);
    const archive = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(archive);
    const link = document.createElement("a");
    link.href = url;
    link.download = "optimized-images.zip";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    showNotice(`Could not create ZIP: ${error instanceof Error ? error.message : "unexpected error"}`);
  } finally {
    refreshSummary();
  }
});

refreshSummary();

function isInstalled() {
  return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

function markInstalled() {
  installButton.disabled = true;
  installButton.querySelector("span").textContent = "App installed";
}

installButton.addEventListener("click", async () => {
  if (installPrompt) {
    installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    installPrompt = null;
    if (choice.outcome === "accepted") markInstalled();
    return;
  }
  installHelp.showModal();
});

closeInstallHelp.addEventListener("click", () => installHelp.close());
installHelp.addEventListener("click", (event) => {
  if (event.target === installHelp) installHelp.close();
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener("appinstalled", markInstalled);
if (isInstalled()) markInstalled();

function getActiveTheme() {
  return document.documentElement.dataset.theme || "light";
}

function updateThemeToggle() {
  const nextTheme = getActiveTheme() === "dark" ? "light" : "dark";
  const label = nextTheme === "dark" ? "Dark mode" : "Light mode";
  themeToggleLabel.textContent = label;
  themeToggle.setAttribute("aria-label", `Switch to ${nextTheme} mode`);
}

themeToggle.addEventListener("click", () => {
  document.documentElement.dataset.theme = getActiveTheme() === "dark" ? "light" : "dark";
  updateThemeToggle();
});
updateThemeToggle();

if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register(new URL("../service-worker.js", import.meta.url)).catch((error) => {
    console.error("Could not register the offline app worker:", error);
    showNotice("Offline support could not be enabled. The optimizer will still work while you are online.");
  });
}
