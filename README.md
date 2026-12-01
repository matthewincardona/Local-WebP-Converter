# WebP Image Optimizer

A static, browser-based image converter. Images are decoded, resized, and encoded on your device; they are never uploaded to a server.

## Run it

Serve this folder with any static HTTP server. For example, with Node.js installed:

```sh
npx serve .
```

Open the local URL printed by the server. No build step or package installation is required. Serving over HTTP is required for install and offline support; browsers may also restrict module workers on `file://` URLs.

## Install as an app

Use the floating **Install app** button. Supported browsers open their native install prompt; otherwise, the button shows instructions for using the browser menu to install the page or create a desktop shortcut. The service worker caches the app shell for offline reopening after the first visit. Browser installation requires a secure context (HTTPS or localhost) and support varies by browser.

## Use it

1. Choose or drop one or more JPEG, PNG, GIF, BMP, or WebP images.
2. Set quality and an optional bulk maximum width or height. Each image can instead use its own maximum width or height; an individual setting overrides the bulk setting for that image. Only one dimension is constrained at a time, and aspect ratio is preserved.
3. Select **Convert images** to start conversion. Adding images or changing settings marks results as needing conversion; select **Re-convert images** to apply the updated settings.
4. Download individual WebP files or use **Download all as ZIP**.

Use the header theme button to switch between light and dark mode. Light mode is the default.

ZIP export uses JSZip from a CDN and therefore needs a network connection when the library has not already been cached. Image conversion itself is local and works without a backend.

## Limitations

- WebP encoding support depends on the browser's canvas encoder. Unsupported encoders produce a per-image error rather than a mislabeled file.
- The browser's canvas WebP encoder may be less efficient than a dedicated libwebp encoder.
- GIF input is converted from its decoded bitmap (typically the first frame); animation is not preserved. Animated WebP input is likewise flattened.
- Very large images and batches still use browser memory, although conversion concurrency is limited to three images.
- If OffscreenCanvas is unavailable, conversion falls back to a main-thread canvas and may briefly use more UI-thread time.
