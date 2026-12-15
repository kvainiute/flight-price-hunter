import os from "node:os";
import path from "node:path";

export const APP_DIR = path.join(os.homedir(), "Library", "Application Support", "flight-price-hunter");
export const DB_FILE = path.join(APP_DIR, "data.db");
export const PREFERENCES_FILE = path.join(APP_DIR, "preferences.json");
