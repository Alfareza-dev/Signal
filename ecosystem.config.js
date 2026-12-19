module.exports = {
  apps: [
    {
      name: 'signal-web',
      cwd: './apps/web',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
    },
    {
      name: 'signal-api',
      cwd: './apps/api',
      script: 'dist/main.js',
      env: {
        NODE_ENV: 'production',
        API_PORT: 4000,
      },
    },
    {
      name: 'signal-worker',
      cwd: './apps/worker',
      script: 'dist/main.js',
      // The clustering embedding model (MiniLM ONNX) stays resident after
      // first use (~430 MB), so idle RSS sits near 580 MB. 800M left too
      // little headroom and pm2 killed the worker mid-job ("could not renew
      // lock"). Chromium runs as child processes and is not counted here.
      max_memory_restart: '1200M',
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
