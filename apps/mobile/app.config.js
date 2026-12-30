const { existsSync } = require('fs');

// Notifications while the app is closed need Firebase. Its file is picked up as soon as it is placed beside this one.
module.exports = ({ config }) =>
  existsSync(__dirname + '/google-services.json') ? { ...config, android: { ...config.android, googleServicesFile: './google-services.json' } } : config;
