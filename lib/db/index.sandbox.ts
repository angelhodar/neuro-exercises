import "../load-env";

import { drizzle } from "drizzle-orm/pglite";
import * as schema from "./schema";

export const db = drizzle({ schema });
