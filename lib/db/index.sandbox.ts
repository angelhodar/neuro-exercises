import "../load-env";

import { drizzle } from "drizzle-orm/pglite";
// oxlint-disable-next-line import/no-namespace -- Drizzle requires the full schema.
import * as schema from "./schema";

export const db = drizzle({ schema });
