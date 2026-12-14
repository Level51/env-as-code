import { gitlabSecret as secret, init } from 'env-as-code';

const outputs = {
  staging: { staging: '.env.api' },
  production: { production: '.env.api' },
  review: { review: '.env.api' },
} as const;

const environment = process.env.CI_ENVIRONMENT_NAME;
if (environment !== 'staging' && environment !== 'production' && environment !== 'review') {
  throw new Error('Expected CI_ENVIRONMENT_NAME to be staging, production, or review');
}

await init({
  environments: ['staging', 'production', 'review'],
  variables: {
    APP_PORT: 8108,
    API_URL: {
      staging: 'https://staging.example.test',
      production: 'https://production.example.test',
      review: 'https://review.example.test',
    },
    API_KEY: secret('ENV_AS_CODE_DEMO_API_KEY'),
  },
})
  .compile(['APP_PORT'], '.env.shared')
  .compile(['API_URL', 'APP_PORT', 'API_KEY'], outputs[environment])
  .execute();
