/**
 * Dynamic layer over app.json: injects secrets/IDs from the environment so they never live in git.
 *
 *   GOOGLE_MAPS_API_KEY  Android Google Maps key (needed for development/EAS builds; Expo Go ships its own)
 *   EAS_PROJECT_ID       written by `eas init`, or set it here for CI builds / Expo push tokens
 */
module.exports = ({ config }) => {
  const mapsKey = process.env.GOOGLE_MAPS_API_KEY;
  const projectId = process.env.EAS_PROJECT_ID ?? config.extra?.eas?.projectId;
  return {
    ...config,
    android: {
      ...config.android,
      ...(mapsKey ? { config: { ...config.android?.config, googleMaps: { apiKey: mapsKey } } } : {}),
    },
    extra: {
      ...config.extra,
      ...(projectId ? { eas: { ...config.extra?.eas, projectId } } : {}),
    },
  };
};
