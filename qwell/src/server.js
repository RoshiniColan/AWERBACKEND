import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const app = createApp({ config });

app.listen(config.port, () => {
  console.log(
    `QWELL Insurance Eligibility API listening on port ${config.port} (mockMode=${config.availity.mockMode})`
  );
});
