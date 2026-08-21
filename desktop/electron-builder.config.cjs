for (const key of ['CSC_LINK', 'CSC_KEY_PASSWORD', 'WIN_CSC_LINK', 'WIN_CSC_KEY_PASSWORD', 'CSC_NAME', 'WIN_CSC_NAME']) delete process.env[key];
process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';

module.exports = {
  appId: 'com.dingdingprojects.codex-config-studio',
  productName: 'Codex Config Studio',
  asar: true,
  electronDist: '../node_modules/electron/dist',
  forceCodeSigning: false,
  npmRebuild: false,
  buildDependenciesFromSource: false,
  directories: {
    output: '../artifacts/squirrel-windows-build4',
    buildResources: 'assets',
  },
  files: ['dist/**/*', 'package.json'],
  win: {
    icon: 'assets/codex-config-studio.ico',
    target: [{ target: 'squirrel', arch: ['x64'] }],
    signExecutable: false,
  },
  squirrelWindows: {
    name: 'CodexConfigStudio',
    artifactName: 'Setup.${ext}',
    msi: false,
    iconUrl: 'https://raw.githubusercontent.com/Ding-Ding-Projects/codex-config-studio/main/desktop/assets/codex-config-studio.ico',
  },
};
