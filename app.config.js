// GitHub Pages serves project sites from /<repository-name>/. The workflow
// supplies GITHUB_PAGES_REPO during the web export so Expo Router prefixes
// routes and static assets correctly. Local Expo development stays at /.
module.exports = ({ config }) => {
  const repositoryName = process.env.GITHUB_PAGES_REPO?.trim();
  const baseUrl = repositoryName ? `/${repositoryName}` : '';

  return {
    ...config,
    experiments: {
      ...config.experiments,
      ...(baseUrl ? { baseUrl } : {}),
    },
  };
};
