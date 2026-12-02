import type { ClientAssets } from "@/app/exercises/assets";

// Only configuration components and schemas belong in the browser import graph.
// Exercise execution modules can contain server-only database operations.
export async function loadClientAssets(
  slug: string
): Promise<ClientAssets | null> {
  try {
    const [{ ConfigFields }, { configSchema, resultSchema, defaultConfig }] =
      await Promise.all([
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The exercise module convention defines the ConfigFields export.
        import(`@/app/exercises/${slug}/${slug}.config`) as Promise<{
          ConfigFields: ClientAssets["ConfigFieldsComponent"];
        }>,
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The exercise module convention defines these schema exports.
        import(`@/app/exercises/${slug}/${slug}.schema`) as Promise<
          Pick<ClientAssets, "configSchema" | "resultSchema" | "defaultConfig">
        >,
      ]);

    return {
      ConfigFieldsComponent: ConfigFields,
      configSchema,
      defaultConfig,
      resultSchema,
    };
  } catch (error) {
    console.error(`Failed to load client assets for slug: ${slug}`, error);
    return null;
  }
}
