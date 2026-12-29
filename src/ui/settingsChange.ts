export type SettingsValue = string | number | boolean;

/** Persist one or more formatting properties in a single host update. */
export type SettingsChange = (object: string, properties: Record<string, SettingsValue>) => void;

export type SettingsReset = () => void;
