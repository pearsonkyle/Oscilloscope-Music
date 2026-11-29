/** Architecture guard: no cycles, core stays pure, packages never import the app. */
module.exports = {
  forbidden: [
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'core-is-pure',
      comment: 'packages/core must not depend on DOM/three/audio/app code.',
      severity: 'error',
      from: { path: '^packages/core' },
      to: { path: '^(packages/(engine|audio|ml|mcp-server)|apps/)|node_modules/(three|react|onnxruntime-web|ws)' },
    },
    { name: 'packages-not-app', severity: 'error', from: { path: '^packages/' }, to: { path: '^apps/' } },
    {
      name: 'no-gpl',
      comment: 'Never depend on GPL/AGPL code (osci-render, Essentia.js).',
      severity: 'error',
      from: {},
      to: { license: 'GPL|AGPL' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(dist|node_modules|\\.venv)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'default'], extensions: ['.ts', '.tsx', '.js'] },
  },
};
