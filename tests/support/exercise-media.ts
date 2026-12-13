import { publicTest } from "@/tests/support/fixtures";

const icons = new Map([
  ["Gato sintético", "🐈"],
  ["Perro sintético", "🐕"],
  ["Pan sintético", "🍞"],
]);

function source(url: URL) {
  return url.searchParams.get("url") ?? url.href;
}

export const mediaTest = publicTest.extend({
  withMedia: true,
  page: async ({ page, testRun }, runTest) => {
    const { media } = testRun;
    if (!media) {
      throw new Error("Preview setup did not return synthetic exercise media");
    }
    // Keep semantic search and the global materialized tag index out of the
    // test. Gameplay still looks up the real run-specific records by ID/tag.
    const tags = [...new Set(media.flatMap((image) => image.tags ?? []))];
    await page.route(
      (url) => url.pathname === "/api/media/search",
      (route) => route.fulfill({ json: { media, success: true } })
    );
    await page.route(
      (url) => url.pathname === "/api/media/tags",
      (route) => route.fulfill({ json: tags })
    );
    const images = new Map(
      media.map((image) => [image.blobKey, icons.get(image.name)])
    );
    await page.route(
      (url) => images.has(source(url)),
      (route) => {
        const icon = images.get(source(new URL(route.request().url())));
        return route.fulfill({
          contentType: "image/svg+xml",
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><text x="40" y="85" font-size="64">${icon}</text></svg>`,
        });
      }
    );
    await runTest(page);
  },
});
