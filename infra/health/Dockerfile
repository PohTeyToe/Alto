# The health check of alto-os.com (health.mjs), on the deploy runner's image, which has Node and Chromium.
FROM alto-deploy-runner
RUN npm install --prefix /health --ignore-scripts --no-audit --no-fund playwright-core@1.66.1
COPY health.mjs /health/health.mjs
USER node
CMD ["node", "/health/health.mjs"]
