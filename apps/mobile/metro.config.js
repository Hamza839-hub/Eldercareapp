const { getDefaultConfig } = require('expo/metro-config');

// Expo detects the npm workspace by itself, so the shared package and the single hoisted React resolve without overrides.
module.exports = getDefaultConfig(__dirname);
