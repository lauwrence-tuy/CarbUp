import { expect, test } from "@playwright/test";
import { prisma, signInFreshUser } from "./session";

const BARCODE = "0012345678905";

test.beforeEach(async ({ context }) => {
  await signInFreshUser(context);
});

test.afterAll(async () => {
  await prisma.$disconnect();
});

test("the camera shows its picture and a scanned barcode is looked up", async ({ page }) => {
  // A drawn canvas stands in for the camera. The detector only "sees" the
  // barcode once the video element is really playing that stream.
  await page.addInitScript((code) => {
    const state = window as unknown as { showBarcode: boolean; cameraTrack: MediaStreamTrack };
    state.showBarcode = false;

    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 180;
      const context = canvas.getContext("2d")!;
      setInterval(() => {
        context.fillStyle = `hsl(${Date.now() % 360} 80% 50%)`;
        context.fillRect(0, 0, 320, 180);
      }, 50);
      const stream = canvas.captureStream();
      state.cameraTrack = stream.getVideoTracks()[0];
      return stream;
    };

    Object.assign(window, {
      BarcodeDetector: class {
        async detect(video: HTMLVideoElement) {
          const playing = !video.paused && video.videoWidth > 0;
          return playing && state.showBarcode ? [{ rawValue: code }] : [];
        }
      }
    });
  }, BARCODE);

  const lookups: string[] = [];
  await page.route("**/api/nutrition/foods/barcode?*", (route) => {
    lookups.push(new URL(route.request().url()).searchParams.get("code") ?? "");
    return route.fulfill({ status: 404, json: { food: null } });
  });

  await page.goto("/nutrition");
  await page.getByRole("button", { name: "Scan a barcode" }).click();
  await page.getByRole("button", { name: "Start camera" }).click();

  await expect(page.getByText("Point the camera at a barcode.")).toBeVisible();
  await expect(page.locator("video")).toBeVisible();
  expect(lookups).toEqual([]);

  // Appears a moment after starting, so the scan loop has to still be running.
  await page.evaluate(() => Object.assign(window, { showBarcode: true }));
  await expect(page.getByText(`No product found for ${BARCODE}.`)).toBeVisible();
  expect(lookups).toEqual([BARCODE]);
  await expect(page.locator("video")).toBeHidden();
  expect(
    await page.evaluate(() => (window as unknown as { cameraTrack: MediaStreamTrack }).cameraTrack.readyState)
  ).toBe("ended");
});
