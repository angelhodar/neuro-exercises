import { drizzle } from "drizzle-orm/pglite";
import * as schema from "@/lib/db/schema";

export const db = drizzle({ schema });
