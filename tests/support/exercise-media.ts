import type { Page } from "@playwright/test";
import type { SelectableMediaSchema } from "@/lib/schemas/medias";

// The runtime reads the same three records from the synthetic preview catalog.
const images = [
  {
    id: -101,
    file: "cat.png",
    name: "Gato sintético",
    tag: "e2e-animal",
    icon: "🐈",
  },
  {
    id: -102,
    file: "dog.png",
    name: "Perro sintético",
    tag: "e2e-animal",
    icon: "🐕",
  },
  {
    id: -103,
    file: "bread.png",
    name: "Pan sintético",
    tag: "e2e-comida",
    icon: "🍞",
  },
];

export async function setupExerciseMedia(page: Page) {
  const media: SelectableMediaSchema[] = images.map(
    ({ id, file, name, tag }) => ({
      blobKey: `e2e/${file}`,
      id,
      name,
      metadata: null,
      mimeType: "image/png",
      tags: [tag],
      thumbnailKey: null,
    })
  );
  // Semantic search would otherwise call the embedding service.
  await page.route(
    (url) => url.pathname === "/api/media/search",
    (route) => route.fulfill({ json: { media, success: true } })
  );
  // Serve both direct thumbnails and optimized images without touching Blob.
  await page.route(
    (url) =>
      images.some(({ file }) =>
        (url.searchParams.get("url") ?? url.pathname).endsWith(`/e2e/${file}`)
      ),
    (route) => {
      const url = new URL(route.request().url());
      const src = url.searchParams.get("url") ?? url.pathname;
      const image = images.find(({ file }) => src.endsWith(`/e2e/${file}`));
      return route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><text x="40" y="85" font-size="64">${image?.icon}</text></svg>`,
      });
    }
  );
}
